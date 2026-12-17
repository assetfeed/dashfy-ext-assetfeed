import type { NoiseSummary, SeriesPoint } from './types'

/** Earlier days needed before a comparison is shown. */
export const MIN_BASELINE_DAYS = 3

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

/**
 * Turn a ratio (last full day divided by the usual level) into a short phrase.
 *
 * @example
 * ```ts
 * describeNoise(2.1)
 * // => 'Twice the usual noise'
 * ```
 */
export function describeNoise(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio) || ratio < 0) {
    return 'No usual level to compare with yet'
  }

  if (ratio < 0.15) {
    return 'Almost silent'
  }

  if (ratio < 0.3) {
    return 'A quarter of the usual noise'
  }

  if (ratio < 0.42) {
    return 'A third of the usual noise'
  }

  if (ratio < 0.62) {
    return 'Half the usual noise'
  }

  if (ratio < 0.85) {
    return 'Quieter than usual'
  }

  if (ratio < 1.15) {
    return 'About the usual noise'
  }

  if (ratio < 1.35) {
    return 'A bit louder than usual'
  }

  if (ratio < 1.75) {
    return '1.5 times the usual noise'
  }

  const times = Math.round(ratio)

  if (times <= 2) {
    return 'Twice the usual noise'
  }

  if (times >= 10) {
    return '10+ times the usual noise'
  }

  return `${times} times the usual noise`
}

/** Format a UTC timestamp as `YYYY-MM-DD`. */
export function toUtcDay(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10)
}

function emptySummary(status: 'no-data' | 'no-baseline', label: string): NoiseSummary {
  return { status, date: '', value: 0, baseline: null, baselineDays: 0, ratio: null, label }
}

/**
 * Compare the last full day with the average of the earlier days.
 *
 * - Days that are not before `now` (UTC) are dropped. The current day is not complete yet.
 * - The last full day is chosen by date, not by position in the list.
 * - Zero-mention days before the first day with mentions are dropped. A zero there
 *   can mean "not tracked yet", not "silent".
 * - Missing values are skipped.
 * - With fewer than {@link MIN_BASELINE_DAYS} earlier days, or an average of zero,
 *   no ratio is returned.
 *
 * @param series - Daily mention counts, in any order
 * @param now - Current time in milliseconds
 */
export function summarizeNoise(series: readonly SeriesPoint[], now: number): NoiseSummary {
  const today = toUtcDay(now)

  const byDate = new Map<string, number>()

  for (const point of series) {
    if (
      typeof point?.date === 'string' &&
      DAY_PATTERN.test(point.date) &&
      point.date < today &&
      typeof point.value === 'number' &&
      Number.isFinite(point.value) &&
      point.value >= 0
    ) {
      byDate.set(point.date, point.value)
    }
  }

  const days = [...byDate.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  const firstTracked = days.findIndex(([, value]) => value > 0)

  if (firstTracked === -1) {
    return emptySummary('no-data', 'No chatter data yet')
  }

  const tracked = days.slice(firstTracked)
  const [date, value] = tracked[tracked.length - 1]!
  const earlier = tracked.slice(0, -1)
  const total = earlier.reduce((sum, [, count]) => sum + count, 0)
  const baseline = earlier.length > 0 ? total / earlier.length : null

  if (baseline === null || baseline <= 0 || earlier.length < MIN_BASELINE_DAYS) {
    return {
      status: 'no-baseline',
      date,
      value,
      baseline,
      baselineDays: earlier.length,
      ratio: null,
      label: describeNoise(null),
    }
  }

  const ratio = value / baseline

  return {
    status: 'ok',
    date,
    value,
    baseline,
    baselineDays: earlier.length,
    ratio,
    label: describeNoise(ratio),
  }
}
