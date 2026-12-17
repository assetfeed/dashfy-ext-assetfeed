export const ASSET_CLASSES = ['crypto', 'stock', 'etf', 'forex', 'commodity'] as const

export type AssetClass = (typeof ASSET_CLASSES)[number]

export interface SeriesPoint {
  date: string
  value: number | null
}

export interface ChartDataResponse {
  success: boolean
  data?: {
    asset?: {
      class?: string
      identifier?: string
      name?: string
    }
    kind?: string
    unit?: string
    days?: number
    series?: SeriesPoint[]
  }
  error?: {
    code?: string
    message?: string
  }
}

export interface NoiseParams {
  class: AssetClass
  symbol: string
}

/**
 * - `ok`: the ratio is available.
 * - `no-baseline`: the last full day has too few earlier days to compare with.
 * - `no-data`: there is no usable full day at all.
 */
export type NoiseStatus = 'ok' | 'no-baseline' | 'no-data'

export interface NoiseSummary {
  status: NoiseStatus
  /** Last full day (UTC), `YYYY-MM-DD`. Empty when there is no data. */
  date: string
  /** Mentions on the last full day. */
  value: number
  /** Average mentions per day over the earlier days. `null` when there is no baseline. */
  baseline: number | null
  /** Number of earlier days used for the baseline. */
  baselineDays: number
  /** `value / baseline`. `null` when there is no baseline. */
  ratio: number | null
  /** Short human-readable text for the ratio. */
  label: string
}

export interface NoiseResult extends NoiseSummary {
  asset: {
    class: string
    identifier: string
    name: string
  }
}
