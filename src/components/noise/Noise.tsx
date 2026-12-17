import {
  useApiSubscription,
  Widget,
  WidgetBody,
  WidgetEmpty,
  WidgetError,
  WidgetErrorBoundary,
  WidgetHeader,
  WidgetLoader,
} from '@getdashfy/ui'
import { Volume2 } from 'lucide-react'

import type { AssetClass, NoiseResult } from '@/types'

const DEFAULT_TITLE = 'Noise'

export interface NoiseProps {
  /**
   * API subscription ID
   * @default 'assetfeed'
   */
  api?: string
  /**
   * API endpoint to call
   * @default 'noise'
   */
  endpoint?: string
  /**
   * Custom widget title
   * @default 'Noise'
   */
  title?: string
  /**
   * Asset class: crypto, stock, etf, forex or commodity
   */
  class: AssetClass
  /**
   * Asset symbol, for example BTC or AAPL
   */
  symbol: string
}

const formatCount = (value: number): string => Math.round(value).toLocaleString('en-US')

/**
 * Shows how noisy an asset was on its last full day, compared with the days before it.
 * "Noise" is the number of mentions per day.
 *
 * @example
 * ```yaml
 * - extension: assetfeed
 *   widget: Noise
 *   class: crypto
 *   symbol: BTC
 * ```
 */
export const Noise = ({
  api = 'assetfeed',
  endpoint = 'noise',
  title,
  class: assetClass,
  symbol,
}: NoiseProps) => {
  const { data, error, loading } = useApiSubscription({
    api,
    endpoint,
    params: { class: assetClass, symbol },
  })

  const headerTitle = title ?? DEFAULT_TITLE
  const noise = data as NoiseResult | null
  const subject = noise?.asset.name
    ? `${symbol.toUpperCase()} - ${noise.asset.name}`
    : symbol.toUpperCase()

  if (loading && !data) {
    return (
      <Widget>
        <WidgetHeader icon={<Volume2 />} subject={subject} title={headerTitle} />
        <WidgetBody>
          <WidgetLoader />
        </WidgetBody>
      </Widget>
    )
  }

  if (error) {
    return (
      <Widget>
        <WidgetHeader icon={<Volume2 />} subject={subject} title={headerTitle} />
        <WidgetBody>
          <WidgetError error={error} />
        </WidgetBody>
      </Widget>
    )
  }

  const resetKeys = [assetClass, symbol, noise?.date ?? '', noise?.value ?? '']

  return (
    <Widget>
      <WidgetHeader icon={<Volume2 />} subject={subject} title={headerTitle} />
      <WidgetBody>
        <WidgetErrorBoundary resetKeys={resetKeys}>
          {!noise ? (
            <WidgetEmpty message={`No data for ${symbol}`} />
          ) : noise.status === 'no-data' ? (
            <WidgetEmpty message={`${noise.label} for ${symbol.toUpperCase()}`} />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
              <div className="text-2xl leading-tight font-semibold" data-testid="noise-label">
                {noise.label}
              </div>
              <div className="text-muted-foreground text-sm">
                {formatCount(noise.value)} mentions on {noise.date}
                {noise.baseline === null ? '' : `, usually ${formatCount(noise.baseline)} a day`}
              </div>
              <div className="text-muted-foreground text-xs" data-testid="noise-source">
                Data: AssetFeed
              </div>
            </div>
          )}
        </WidgetErrorBoundary>
      </WidgetBody>
    </Widget>
  )
}
