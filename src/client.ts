import type { APIRegistration, RequestOptions } from '@getdashfy/types'
import { getErrorMessage } from '@getdashfy/utils'

import { summarizeNoise } from './noise'
import type { AssetClass, ChartDataResponse, NoiseParams, NoiseResult } from './types'
import { ASSET_CLASSES } from './types'

const DEFAULT_API_BASE_URL = 'https://api.assetfeed.com'
const DEFAULT_TIMEOUT = 10_000
const DEFAULT_DAYS = 7
const DEFAULT_CACHE_TTL = 3 * 60 * 60 * 1000
const DEFAULT_ERROR_CACHE_TTL = 5 * 60 * 1000
const DEFAULT_USER_AGENT = 'dashfy-ext-assetfeed'
const MAX_CACHE_ENTRIES = 200
const ALLOWED_DAYS = [3, 7, 14, 30, 90, 180, 365]

export interface AssetFeedClientConfig {
  /**
   * AssetFeed API key. Required. It stays on the server and is never sent to the browser.
   * @see https://assetfeed.com/market-data/api
   */
  apiKey: string
  /**
   * AssetFeed API base URL
   * @default 'https://api.assetfeed.com'
   */
  baseUrl?: string
  /**
   * Request timeout in milliseconds
   * @default 10_000
   */
  timeout?: number
  /**
   * How many days of history to request. The last full day is compared with the days before it.
   * How far back a key can go depends on the key. Allowed values: 3, 7, 14, 30, 90, 180, 365.
   * @default 7
   */
  days?: number
  /**
   * How long a result is kept in memory, in milliseconds. Dashfy polls often,
   * but the numbers change once a day, so most polls are served from this cache.
   * @default 10_800_000 (3 hours)
   */
  cacheTtl?: number
  /**
   * How long a failed request is remembered before it is tried again, in milliseconds.
   * @default 300_000 (5 minutes)
   */
  errorCacheTtl?: number
  /**
   * Clock used for the cache and for the current UTC day. Meant for tests.
   * @default Date.now
   */
  now?: () => number
}

interface CacheEntry {
  expires: number
  promise: Promise<NoiseResult>
}

/**
 * Remove the key from a message, in case an upstream error echoes it back.
 */
function redact(message: string, apiKey: string): string {
  return apiKey ? message.split(apiKey).join('***') : message
}

/**
 * Turn an HTTP error from the Dashfy request helper into a short message.
 */
function describeHttpError(error: unknown, apiKey: string): string {
  const raw = redact(getErrorMessage(error), apiKey)
  const match = /^HTTP (\d{3}):\s*([\s\S]*)$/.exec(raw)

  if (!match) {
    return raw
  }

  const [, status, body = ''] = match
  let detail = ''

  try {
    const parsed = JSON.parse(body) as ChartDataResponse
    detail = parsed.error?.message ?? ''
  } catch {
    detail = ''
  }

  switch (status) {
    case '401':
      return 'The AssetFeed API key was rejected'
    case '403':
      return detail || 'The AssetFeed key does not allow this much history'
    case '422':
      return detail || 'Unknown asset'
    case '429':
      return 'AssetFeed rate limit reached. The tile will retry later'
    default:
      return detail ? `HTTP ${status}: ${detail}` : `HTTP ${status}`
  }
}

function parseParams(params: Partial<NoiseParams> | undefined): NoiseParams {
  const assetClass = String(params?.class ?? '')
    .trim()
    .toLowerCase()
  const symbol = String(params?.symbol ?? '').trim()

  if (!ASSET_CLASSES.includes(assetClass as AssetClass)) {
    throw new Error(`class must be one of: ${ASSET_CLASSES.join(', ')}`)
  }

  if (!symbol || symbol.length > 64) {
    throw new Error('symbol is required (for example BTC or AAPL)')
  }

  return { class: assetClass as AssetClass, symbol }
}

/**
 * Creates an AssetFeed client that reports how noisy an asset was on its last full day.
 *
 * The client runs on the Dashfy server. The API key is sent from there as a request header.
 * Widgets only receive the computed result.
 *
 * @param config - Client configuration
 * @returns API registration function for Dashfy
 *
 * @example
 * ```ts
 * import { Dashfy } from '@getdashfy/server'
 * import { createAssetFeedClient } from 'dashfy-ext-assetfeed/client'
 *
 * const dashfy = new Dashfy()
 *
 * dashfy.registerApi(
 *   'assetfeed',
 *   createAssetFeedClient({
 *     apiKey: process.env.ASSETFEED_API_KEY!,
 *   }),
 * )
 * ```
 */
export function createAssetFeedClient(config: AssetFeedClientConfig): APIRegistration {
  const {
    apiKey,
    baseUrl = DEFAULT_API_BASE_URL,
    timeout = DEFAULT_TIMEOUT,
    days = DEFAULT_DAYS,
    cacheTtl = DEFAULT_CACHE_TTL,
    errorCacheTtl = DEFAULT_ERROR_CACHE_TTL,
    now = Date.now,
  } = config

  if (!apiKey) {
    throw new Error(
      'dashfy-ext-assetfeed requires an AssetFeed API key. Set ASSETFEED_API_KEY or pass apiKey to createAssetFeedClient.',
    )
  }

  if (!ALLOWED_DAYS.includes(days)) {
    throw new Error(`days must be one of: ${ALLOWED_DAYS.join(', ')}`)
  }

  return ({ logger, request }) => {
    if (!request) {
      throw new Error(
        'dashfy-ext-assetfeed requires the request helper. Make sure you are using @getdashfy/server',
      )
    }

    const cache = new Map<string, CacheEntry>()

    const fetchNoise = async ({ class: assetClass, symbol }: NoiseParams): Promise<NoiseResult> => {
      const url = new URL('/api/v2/get_chart_data', baseUrl)
      url.searchParams.set('class', assetClass)
      url.searchParams.set('identifier', symbol)
      url.searchParams.set('kind', 'mentions')
      url.searchParams.set('days', String(days))

      const requestOptions: RequestOptions = {
        url: url.toString(),
        method: 'GET',
        headers: {
          'User-Agent': DEFAULT_USER_AGENT,
          'X-Api-Token': apiKey,
        },
        timeout,
      }

      logger.info(`[assetfeed] Fetching mentions for ${assetClass}/${symbol} (${days} days)`)

      let body: ChartDataResponse

      try {
        body = (await request(requestOptions)) as ChartDataResponse
      } catch (error) {
        throw new Error(`AssetFeed API error: ${describeHttpError(error, apiKey)}`)
      }

      if (!body?.success || !body.data || !Array.isArray(body.data.series)) {
        const detail = redact(body?.error?.message ?? 'unexpected response', apiKey)
        throw new Error(`AssetFeed API error: ${detail}`)
      }

      const summary = summarizeNoise(body.data.series, now())
      const asset = body.data.asset

      return {
        ...summary,
        asset: {
          class: asset?.class ?? assetClass,
          identifier: asset?.identifier ?? symbol,
          name: asset?.name ?? symbol,
        },
      }
    }

    return {
      /**
       * Get how noisy an asset was on its last full day, compared with the days before.
       * Results are cached, so frequent polling does not use up the API quota.
       */
      noise: (params: NoiseParams): Promise<NoiseResult> => {
        const parsed = parseParams(params)
        const cacheKey = `${parsed.class}:${parsed.symbol.toLowerCase()}`
        const cached = cache.get(cacheKey)

        if (cached && cached.expires > now()) {
          return cached.promise
        }

        const promise = fetchNoise(parsed)
        const entry: CacheEntry = { expires: now() + cacheTtl, promise }
        cache.set(cacheKey, entry)

        if (cache.size > MAX_CACHE_ENTRIES) {
          const oldest = cache.keys().next().value
          if (oldest !== undefined) {
            cache.delete(oldest)
          }
        }

        promise.catch((error: unknown) => {
          logger.warn(`[assetfeed] ${getErrorMessage(error)}`)
          entry.expires = now() + errorCacheTtl
        })

        return promise
      },
    }
  }
}
