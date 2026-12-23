import { describe, expect, it, vi } from 'vitest'
import { createRemoteSpeechSynthesizer, type RemoteSpeechConfig } from './remote-speech.js'
import { bailianFrame } from './bailian.js'
import { pcmRate } from './streaming-audio.js'
import { volcengineFrame } from './volcengine.js'

type Provider = 'bailian' | 'volcengine'
type PcmEvent = Readonly<{ atMs: number; data?: string; done?: boolean }>
type PcmPlaybackMetrics = Readonly<{
  baselineFirstAudioMs: number
  candidateFirstAudioMs: number
  candidateEndMs: number
  underflowCount: number
  maxBufferedBytes: number
  cancelledBeforeFinal: boolean
}>

const bytesPerSecond = pcmRate * 2
const pcmChunk = (sampleCount: number, value = 0.25): string => {
  const bytes = Buffer.alloc(sampleCount * 2)
  for (let index = 0; index < sampleCount; index++)
    bytes.writeInt16LE(Math.round(value * 32767), index * 2)
  return bytes.toString('base64')
}

const providerEvents = (provider: Provider): PcmEvent[] => {
  const first = pcmChunk(2_400)
  const second = pcmChunk(2_400, -0.25)
  const parsed = [
    provider === 'bailian'
      ? bailianFrame({
          output: { type: 'sentence-synthesis', finish_reason: 'null', audio: { data: first } }
        })
      : volcengineFrame({ event: 'audio', audio: first }),
    provider === 'bailian'
      ? bailianFrame({
          output: { type: 'sentence-synthesis', finish_reason: 'null', audio: { data: second } }
        })
      : volcengineFrame({ event: 'audio', audio: second }),
    provider === 'bailian'
      ? bailianFrame({ output: { finish_reason: 'stop', audio: { data: '' } } })
      : volcengineFrame({
          event: 'final',
          reason: 'TTS_STREAM_FINAL_REASON_CLOSED',
          is_final: true
        })
  ]
  return [
    { atMs: 40, data: parsed[0].data as string },
    { atMs: 100, data: parsed[1].data as string },
    { atMs: 180, done: parsed[2].done }
  ]
}

const evaluatePlayback = (events: readonly PcmEvent[], cancelAtMs?: number): PcmPlaybackMetrics => {
  const finalEvent = events.find((event) => event.done)?.atMs ?? Infinity
  const baselineFirstAudioMs =
    cancelAtMs !== undefined && cancelAtMs < finalEvent ? Infinity : finalEvent
  const bytesPerMs = bytesPerSecond / 1000
  const maxBufferBytes = bytesPerSecond * 0.2
  let candidateFirstAudioMs = Infinity
  let candidateEndMs = Infinity
  let underflowCount = 0
  let bufferedBytes = 0
  let maxBuffered = 0
  let previousAtMs = 0
  let playing = false
  let cancelledBeforeFinal = false

  for (const event of events) {
    if (cancelAtMs !== undefined && event.atMs >= cancelAtMs) {
      cancelledBeforeFinal = cancelAtMs < finalEvent
      break
    }
    if (playing) {
      bufferedBytes -= (event.atMs - previousAtMs) * bytesPerMs
      if (bufferedBytes < 0) {
        underflowCount++
        bufferedBytes = 0
        playing = false
      }
    }
    previousAtMs = event.atMs
    if (event.data) {
      const bytes = Buffer.byteLength(event.data, 'base64')
      if (!playing) {
        playing = true
        candidateFirstAudioMs = event.atMs
      }
      bufferedBytes = Math.min(maxBufferBytes, bufferedBytes + bytes)
      maxBuffered = Math.max(maxBuffered, bufferedBytes)
    }
    if (event.done) {
      candidateEndMs = event.atMs + bufferedBytes / bytesPerMs
      break
    }
  }
  return {
    baselineFirstAudioMs,
    candidateFirstAudioMs,
    candidateEndMs,
    underflowCount,
    maxBufferedBytes: maxBuffered,
    cancelledBeforeFinal
  }
}

describe('provider streaming playback PoC', () => {
  it.each(['bailian', 'volcengine'] as const)(
    'compares chunk playback with aggregate playback for %s',
    (provider) => {
      const metrics = evaluatePlayback(providerEvents(provider))
      expect(metrics.candidateFirstAudioMs).toBe(40)
      expect(metrics.baselineFirstAudioMs).toBe(180)
      expect(metrics.candidateFirstAudioMs).toBeLessThan(metrics.baselineFirstAudioMs * 0.5)
      expect(metrics.maxBufferedBytes).toBeLessThanOrEqual(bytesPerSecond * 0.2)
    }
  )

  it.each(['bailian', 'volcengine'] as const)(
    'cancels before the final marker without publishing late audio for %s',
    (provider) => {
      const metrics = evaluatePlayback(providerEvents(provider), 120)
      expect(metrics.candidateFirstAudioMs).toBe(40)
      expect(metrics.baselineFirstAudioMs).toBe(Infinity)
      expect(metrics.cancelledBeforeFinal).toBe(true)
    }
  )

  it.each(['bailian', 'volcengine'] as const)(
    'keeps jitter bounded and reports an underflow instead of unbounded buffering for %s',
    (provider) => {
      const events = providerEvents(provider).map((event, index) =>
        index === 1 ? { ...event, atMs: 260 } : event
      )
      const metrics = evaluatePlayback(events)
      expect(metrics.maxBufferedBytes).toBeLessThanOrEqual(bytesPerSecond * 0.2)
      expect(metrics.underflowCount).toBe(1)
    }
  )
})

describe('provider streaming resource cleanup PoC', () => {
  const configs: Record<Provider, RemoteSpeechConfig> = {
    bailian: {
      kind: 'remote-http',
      style: 'bailian',
      model: 'qwen-audio-3.1-tts-flash',
      voice: 'longanhuan_v3.1',
      apiKey: 'poc-only',
      endpoint:
        'https://ws-demo.cn-beijing.maas.aliyuncs.com/api/v1/services/audio/tts/SpeechSynthesizer'
    },
    volcengine: {
      kind: 'remote-http',
      style: 'volcengine',
      model: 'doubao-seed-tts-3.0',
      voice: 'voice_1',
      apiKey: 'poc-only',
      endpoint: 'https://voice.cn-beijing.volces.com/api/v3/text-to-speech/voice_1/streaming'
    }
  }

  it.each(['bailian', 'volcengine'] as const)(
    'cancels the response reader and releases the body for %s',
    async (provider) => {
      const controller = new AbortController()
      const cancel = vi.fn()
      const initial =
        provider === 'bailian'
          ? `event:result\ndata:${JSON.stringify({ output: { type: 'sentence-synthesis', finish_reason: 'null', audio: { data: pcmChunk(2_400) } } })}\n\n`
          : `{"event":"ready"}\n{"event":"audio","audio":"${pcmChunk(2_400)}"}\n`
      const stream = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(Buffer.from(initial))
        },
        cancel
      })
      const synth = createRemoteSpeechSynthesizer(configs[provider], {
        signal: controller.signal,
        fetch: async () => new Response(stream)
      })
      const pending = synth.synthesize('PoC cancellation')
      await vi.waitFor(() => expect(stream.locked).toBe(true))
      controller.abort()
      await expect(pending).rejects.toThrow(/cancelled|failed|timed out/)
      expect(cancel).toHaveBeenCalledOnce()
      expect(stream.locked).toBe(false)
    }
  )
})
