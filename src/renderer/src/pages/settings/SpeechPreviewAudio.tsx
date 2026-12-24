import type { LocalSpeechLanguage } from '../../../../shared/speech-model-settings'
import { Button } from '@/components/ui/button'
import { Alert } from '@/components/ui/alert'
import { useEffect, useState, useRef } from 'react'
import { useTranslation } from 'react-i18next'

export function SpeechPreviewAudio({
  url,
  audio
}: {
  url: string
  audio: React.RefObject<HTMLAudioElement | null>
}): React.JSX.Element {
  const { t } = useTranslation()
  const [blocked, setBlocked] = useState(false)

  useEffect(() => {
    const player = audio.current
    if (!player) return
    let current = true
    void player.play().catch(() => {
      if (current) setBlocked(true)
    })
    return () => {
      current = false
      player.pause()
    }
  }, [audio, url])

  return (
    <>
      <audio
        controls
        ref={audio}
        className="h-9 w-full min-w-0 max-w-[300px]"
        aria-label={t('Preview')}
        src={url}
        onPlaying={() => setBlocked(false)}
        onError={() => setBlocked(true)}
      />
      {blocked && (
        <p role="status" className="col-span-full min-w-0 text-sm text-muted-foreground">
          {t('Preview did not start. Press Play or check your audio output.')}
        </p>
      )}
    </>
  )
}

// Previews never resolve a remote service, even if another window changes the default voice.
export function LocalSpeechPreview({
  language
}: {
  language: LocalSpeechLanguage
}): React.JSX.Element {
  const { t } = useTranslation()
  const audio = useRef<HTMLAudioElement>(null)
  const pending = useRef<string | undefined>(undefined)
  const [url, setUrl] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const cancel = (): void => {
    const id = pending.current
    pending.current = undefined
    if (id) void window.api.speech.cancelReadAnswer(id).catch(() => undefined)
  }
  useEffect(() => cancel, [])
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url)
    },
    [url]
  )
  const test = async (): Promise<void> => {
    if (pending.current) {
      cancel()
      setBusy(false)
      return
    }
    const requestId = crypto.randomUUID()
    pending.current = requestId
    setBusy(true)
    setFailed(false)
    setUrl(undefined)
    try {
      const result = await window.api.speech.readAnswerSegment({
        requestId,
        messageId: 'local-preview',
        content: '',
        sequence: 0,
        localPreviewLanguage: language
      })
      if (pending.current !== requestId) return
      if (result.requestId !== requestId || result.messageId !== 'local-preview' || !result.isLast)
        throw new Error('Invalid preview.')
      const bytes = Uint8Array.from(atob(result.audioBase64), (c) => c.charCodeAt(0))
      setUrl(URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' })))
    } catch {
      if (pending.current === requestId) setFailed(true)
    } finally {
      if (pending.current === requestId) {
        pending.current = undefined
        setBusy(false)
      }
    }
  }
  return (
    <div className="min-w-0 space-y-2">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="outline" onClick={() => void test()}>
          {busy ? t('Cancel') : t('Test voice')}
        </Button>
        {url && <SpeechPreviewAudio url={url} audio={audio} />}
      </div>
      {failed && (
        <Alert
          variant="inline"
          level="warning"
          role="alert"
          description={t('Local preview failed. Check the model and try again.')}
        />
      )}
    </div>
  )
}
