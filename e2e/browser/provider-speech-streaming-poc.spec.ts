import { expect } from '@playwright/test'
import { test } from '@playwright/test'

type PocResult = {
  contextState: string
  cancelled: boolean
  scheduledChunks: number
  underflowCount: number
  firstAudioMs?: number
  baselineFirstAudioMs: number
}

type PocWindow = Window & {
  runProviderStreamingPoc: (provider: string, scenario?: string) => Promise<PocResult>
}

test.describe('provider speech streaming PoC', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/provider-speech-streaming-poc.html')
  })

  for (const provider of ['bailian', 'volcengine']) {
    test(`starts ${provider} playback before aggregate completion`, async ({ page }) => {
      const result = await page.evaluate(
        (name) => (window as PocWindow).runProviderStreamingPoc(name),
        provider
      )
      expect(result.contextState).toBe('closed')
      expect(result.cancelled).toBe(false)
      expect(result.scheduledChunks).toBe(3)
      expect(result.firstAudioMs).toBeLessThan(result.baselineFirstAudioMs * 0.5)
      expect(result.underflowCount).toBe(0)
    })

    test(`keeps ${provider} buffering bounded under jitter`, async ({ page }) => {
      const result = await page.evaluate(
        (name) => (window as PocWindow).runProviderStreamingPoc(name, 'jitter'),
        provider
      )
      expect(result.contextState).toBe('closed')
      expect(result.cancelled).toBe(false)
      expect(result.scheduledChunks).toBe(3)
      expect(result.underflowCount).toBe(1)
    })

    test(`stops ${provider} playback before the final chunk on cancellation`, async ({ page }) => {
      const result = await page.evaluate(
        (name) => (window as PocWindow).runProviderStreamingPoc(name, 'cancel'),
        provider
      )
      expect(result.contextState).toBe('closed')
      expect(result.cancelled).toBe(true)
      expect(result.scheduledChunks).toBe(2)
      expect(result.firstAudioMs).toBeLessThan(120)
    })
  }
})
