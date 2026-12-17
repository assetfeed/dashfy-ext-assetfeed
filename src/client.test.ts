import { describe, expect, it, vi } from 'vitest'

import { createAssetFeedClient } from './client'
import { toUtcDay } from './noise'
import type { NoiseParams, NoiseResult } from './types'

const TEST_KEY = 'test-key-1234'
const NOW = Date.UTC(2031, 2, 10, 14, 30)

const mockLogger = {
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
}

const seriesFor = (values: number[]) =>
  values.map((value, index) => ({
    date: toUtcDay(Date.UTC(2031, 2, 9) - (values.length - 1 - index) * 86_400_000),
    value,
  }))

const okBody = (values: number[] = [100, 100, 100, 100, 100, 100, 200]) => ({
  success: true,
  data: {
    asset: { class: 'crypto', identifier: 'bitcoin', name: 'Bitcoin' },
    kind: 'mentions',
    unit: 'mentions per day',
    days: 7,
    series: seriesFor(values),
  },
  meta: null,
})

const setup = (
  response: unknown = okBody(),
  config: Partial<Parameters<typeof createAssetFeedClient>[0]> = {},
) => {
  const mockRequest = vi
    .fn()
    .mockImplementation(() =>
      response instanceof Error ? Promise.reject(response) : Promise.resolve(response),
    )
  const clock = { time: NOW }
  const client = createAssetFeedClient({
    apiKey: TEST_KEY,
    now: () => clock.time,
    ...config,
  })
  const api = client({ logger: mockLogger, request: mockRequest })
  const noise = api.noise as (params: NoiseParams) => Promise<NoiseResult>

  return { mockRequest, noise, clock }
}

describe('createAssetFeedClient', () => {
  it('creates a client function', () => {
    expect(typeof createAssetFeedClient({ apiKey: TEST_KEY })).toBe('function')
  })

  it('throws when the key is missing', () => {
    expect(() => createAssetFeedClient({ apiKey: '' })).toThrow(
      'dashfy-ext-assetfeed requires an AssetFeed API key',
    )
  })

  it('throws when days is not supported', () => {
    expect(() => createAssetFeedClient({ apiKey: TEST_KEY, days: 8 })).toThrow(
      'days must be one of',
    )
  })

  it('throws when the request helper is missing', () => {
    const client = createAssetFeedClient({ apiKey: TEST_KEY })

    expect(() => client({ logger: mockLogger, request: undefined })).toThrow(
      'dashfy-ext-assetfeed requires the request helper',
    )
  })

  describe('noise endpoint', () => {
    it('requests 7 days of mentions and sends the key as a header', async () => {
      const { mockRequest, noise } = setup()

      await noise({ class: 'crypto', symbol: 'BTC' })

      expect(mockRequest).toHaveBeenCalledTimes(1)
      const options = mockRequest.mock.calls[0]![0] as {
        url: string
        method: string
        headers: Record<string, string>
      }
      const url = new URL(options.url)

      expect(url.origin).toBe('https://api.assetfeed.com')
      expect(url.pathname).toBe('/api/v2/get_chart_data')
      expect(url.searchParams.get('class')).toBe('crypto')
      expect(url.searchParams.get('identifier')).toBe('BTC')
      expect(url.searchParams.get('kind')).toBe('mentions')
      expect(url.searchParams.get('days')).toBe('7')
      expect(options.method).toBe('GET')
      expect(options.headers['X-Api-Token']).toBe(TEST_KEY)
      expect(options.url).not.toContain(TEST_KEY)
    })

    it('returns the summary and the asset', async () => {
      const { noise } = setup()

      const result = await noise({ class: 'crypto', symbol: 'BTC' })

      expect(result).toMatchObject({
        status: 'ok',
        date: '2031-03-09',
        value: 200,
        baseline: 100,
        ratio: 2,
        label: 'Twice the usual noise',
        asset: { class: 'crypto', identifier: 'bitcoin', name: 'Bitcoin' },
      })
    })

    it('does not put the key in the result', async () => {
      const { noise } = setup()

      const result = await noise({ class: 'crypto', symbol: 'BTC' })

      expect(JSON.stringify(result)).not.toContain(TEST_KEY)
    })

    it('encodes the symbol in the URL', async () => {
      const { mockRequest, noise } = setup()

      await noise({ class: 'forex', symbol: 'EUR/USD&days=365' })

      const url = new URL((mockRequest.mock.calls[0]![0] as { url: string }).url)
      expect(url.searchParams.get('identifier')).toBe('EUR/USD&days=365')
      expect(url.searchParams.get('days')).toBe('7')
    })

    it('accepts the class in any letter case', async () => {
      const { mockRequest, noise } = setup()

      await noise({ class: 'Stock' as never, symbol: ' AAPL ' })

      const url = new URL((mockRequest.mock.calls[0]![0] as { url: string }).url)
      expect(url.searchParams.get('class')).toBe('stock')
      expect(url.searchParams.get('identifier')).toBe('AAPL')
    })

    it('rejects an unknown class without calling the API', () => {
      const { mockRequest, noise } = setup()

      expect(() => noise({ class: 'bond' as never, symbol: 'X' })).toThrow('class must be one of')
      expect(mockRequest).not.toHaveBeenCalled()
    })

    it('rejects an empty symbol without calling the API', () => {
      const { mockRequest, noise } = setup()

      expect(() => noise({ class: 'crypto', symbol: '  ' })).toThrow('symbol is required')
      expect(() => noise({ class: 'crypto' } as never)).toThrow('symbol is required')
      expect(mockRequest).not.toHaveBeenCalled()
    })

    it('handles an empty series', async () => {
      const { noise } = setup(okBody([]))

      const result = await noise({ class: 'crypto', symbol: 'BTC' })

      expect(result.status).toBe('no-data')
      expect(result.ratio).toBeNull()
    })
  })

  describe('cache', () => {
    it('serves repeated polls from memory', async () => {
      const { mockRequest, noise, clock } = setup()

      await noise({ class: 'crypto', symbol: 'BTC' })
      clock.time += 60 * 60 * 1000
      await noise({ class: 'crypto', symbol: 'btc' })

      expect(mockRequest).toHaveBeenCalledTimes(1)
    })

    it('refreshes after the cache time', async () => {
      const { mockRequest, noise, clock } = setup()

      await noise({ class: 'crypto', symbol: 'BTC' })
      clock.time += 3 * 60 * 60 * 1000 + 1
      await noise({ class: 'crypto', symbol: 'BTC' })

      expect(mockRequest).toHaveBeenCalledTimes(2)
    })

    it('keeps different assets apart', async () => {
      const { mockRequest, noise } = setup()

      await noise({ class: 'crypto', symbol: 'BTC' })
      await noise({ class: 'crypto', symbol: 'ETH' })
      await noise({ class: 'stock', symbol: 'BTC' })

      expect(mockRequest).toHaveBeenCalledTimes(3)
    })

    it('shares one request between parallel polls', async () => {
      const { mockRequest, noise } = setup()

      await Promise.all([
        noise({ class: 'crypto', symbol: 'BTC' }),
        noise({ class: 'crypto', symbol: 'BTC' }),
      ])

      expect(mockRequest).toHaveBeenCalledTimes(1)
    })

    it('uses the cache time from the config', async () => {
      const { mockRequest, noise, clock } = setup(okBody(), { cacheTtl: 1000 })

      await noise({ class: 'crypto', symbol: 'BTC' })
      clock.time += 1001
      await noise({ class: 'crypto', symbol: 'BTC' })

      expect(mockRequest).toHaveBeenCalledTimes(2)
    })

    it('retries a failed request only after a short wait', async () => {
      const { mockRequest, noise, clock } = setup(new Error('HTTP 429: {}'))

      await expect(noise({ class: 'crypto', symbol: 'BTC' })).rejects.toThrow('rate limit')
      clock.time += 60 * 1000
      await expect(noise({ class: 'crypto', symbol: 'BTC' })).rejects.toThrow('rate limit')
      expect(mockRequest).toHaveBeenCalledTimes(1)

      clock.time += 5 * 60 * 1000
      await expect(noise({ class: 'crypto', symbol: 'BTC' })).rejects.toThrow('rate limit')
      expect(mockRequest).toHaveBeenCalledTimes(2)
    })
  })

  describe('errors', () => {
    const errorBody = (code: string, message: string) =>
      new Error(
        `HTTP ${code}: ${JSON.stringify({ success: false, error: { code: 'x', message } })}`,
      )

    it('explains a rejected key', async () => {
      const { noise } = setup(errorBody('401', 'Invalid or revoked API key.'))

      await expect(noise({ class: 'crypto', symbol: 'BTC' })).rejects.toThrow(
        'AssetFeed API error: The AssetFeed API key was rejected',
      )
    })

    it('passes on the message for a history limit', async () => {
      const { noise } = setup(errorBody('403', 'days is limited to 7 for this key'))

      await expect(noise({ class: 'crypto', symbol: 'BTC' })).rejects.toThrow(
        'days is limited to 7 for this key',
      )
    })

    it('passes on the message for an unknown asset', async () => {
      const { noise } = setup(errorBody('422', 'No crypto found for identifier: nope.'))

      await expect(noise({ class: 'crypto', symbol: 'nope' })).rejects.toThrow(
        'No crypto found for identifier: nope.',
      )
    })

    it('explains the rate limit', async () => {
      const { noise } = setup(errorBody('429', 'slow down'))

      await expect(noise({ class: 'crypto', symbol: 'BTC' })).rejects.toThrow(
        'AssetFeed rate limit reached',
      )
    })

    it('wraps network failures', async () => {
      const { noise } = setup(new Error('network down'))

      await expect(noise({ class: 'crypto', symbol: 'BTC' })).rejects.toThrow(
        'AssetFeed API error: network down',
      )
    })

    it('rejects an unsuccessful body', async () => {
      const { noise } = setup({ success: false, error: { message: 'nope' } })

      await expect(noise({ class: 'crypto', symbol: 'BTC' })).rejects.toThrow(
        'AssetFeed API error: nope',
      )
    })

    it('rejects a body without a series', async () => {
      const { noise } = setup({ success: true, data: {} })

      await expect(noise({ class: 'crypto', symbol: 'BTC' })).rejects.toThrow(
        'AssetFeed API error: unexpected response',
      )
    })

    it('removes the key from error text', async () => {
      const { noise } = setup(new Error(`failed for ${TEST_KEY}`))

      await expect(noise({ class: 'crypto', symbol: 'BTC' })).rejects.toThrow(
        'AssetFeed API error: failed for ***',
      )
    })
  })
})
