import { describe, expect, it } from 'vitest'

import { describeNoise, MIN_BASELINE_DAYS, summarizeNoise, toUtcDay } from './noise'
import type { SeriesPoint } from './types'

const NOW = Date.UTC(2031, 2, 10, 14, 30)

const days = (values: (number | null)[], lastDate = '2031-03-09'): SeriesPoint[] => {
  const end = Date.parse(`${lastDate}T00:00:00Z`)

  return values.map((value, index) => ({
    date: toUtcDay(end - (values.length - 1 - index) * 86_400_000),
    value,
  }))
}

describe('describeNoise', () => {
  it.each([
    [0, 'Almost silent'],
    [0.1, 'Almost silent'],
    [0.25, 'A quarter of the usual noise'],
    [0.33, 'A third of the usual noise'],
    [0.5, 'Half the usual noise'],
    [0.7, 'Quieter than usual'],
    [1, 'About the usual noise'],
    [1.2, 'A bit louder than usual'],
    [1.5, '1.5 times the usual noise'],
    [2, 'Twice the usual noise'],
    [2.3, 'Twice the usual noise'],
    [3, '3 times the usual noise'],
    [4.2, '4 times the usual noise'],
    [9.4, '9 times the usual noise'],
    [10, '10+ times the usual noise'],
    [250, '10+ times the usual noise'],
  ])('describes ratio %s as "%s"', (ratio, label) => {
    expect(describeNoise(ratio)).toBe(label)
  })

  it('handles missing and invalid ratios', () => {
    expect(describeNoise(null)).toBe('No usual level to compare with yet')
    expect(describeNoise(undefined)).toBe('No usual level to compare with yet')
    expect(describeNoise(Number.NaN)).toBe('No usual level to compare with yet')
    expect(describeNoise(Number.POSITIVE_INFINITY)).toBe('No usual level to compare with yet')
    expect(describeNoise(-1)).toBe('No usual level to compare with yet')
  })

  it('does not jump over a band at the edges', () => {
    expect(describeNoise(0.8499)).toBe('Quieter than usual')
    expect(describeNoise(0.85)).toBe('About the usual noise')
    expect(describeNoise(1.7499)).toBe('1.5 times the usual noise')
    expect(describeNoise(1.75)).toBe('Twice the usual noise')
    expect(describeNoise(2.4999)).toBe('Twice the usual noise')
    expect(describeNoise(2.5)).toBe('3 times the usual noise')
  })
})

describe('summarizeNoise', () => {
  it('compares the last full day with the average of the earlier days', () => {
    const result = summarizeNoise(days([100, 100, 100, 100, 100, 100, 200]), NOW)

    expect(result).toMatchObject({
      status: 'ok',
      date: '2031-03-09',
      value: 200,
      baseline: 100,
      baselineDays: 6,
      ratio: 2,
      label: 'Twice the usual noise',
    })
  })

  it('works on a 7 day window', () => {
    const result = summarizeNoise(days([50, 60, 40, 55, 45, 50, 25]), NOW)

    expect(result.status).toBe('ok')
    expect(result.baselineDays).toBe(6)
    expect(result.ratio).toBeCloseTo(0.5, 5)
    expect(result.label).toBe('Half the usual noise')
  })

  it('drops the current, incomplete day', () => {
    const series = [...days([100, 100, 100, 100, 100, 100, 100]), { date: '2031-03-10', value: 5 }]
    const result = summarizeNoise(series, NOW)

    expect(result.date).toBe('2031-03-09')
    expect(result.value).toBe(100)
    expect(result.ratio).toBe(1)
  })

  it('drops days after today', () => {
    const series = [...days([10, 10, 10, 10]), { date: '2031-03-12', value: 999 }]

    expect(summarizeNoise(series, NOW).value).toBe(10)
  })

  it('picks the last full day by date, not by position', () => {
    const series = days([100, 100, 100, 100, 100, 100, 300]).reverse()
    const result = summarizeNoise(series, NOW)

    expect(result.date).toBe('2031-03-09')
    expect(result.value).toBe(300)
    expect(result.ratio).toBe(3)
  })

  it('uses the newest available day when the latest day is not there yet', () => {
    const series = days([100, 100, 100, 100, 100, 100, 150], '2031-03-08')
    const result = summarizeNoise(series, NOW)

    expect(result.date).toBe('2031-03-08')
    expect(result.ratio).toBe(1.5)
  })

  it('ignores zero days before the first day with mentions', () => {
    const result = summarizeNoise(days([0, 0, 0, 100, 100, 100, 100]), NOW)

    expect(result.baselineDays).toBe(3)
    expect(result.ratio).toBe(1)
  })

  it('keeps zero days after tracking began', () => {
    const result = summarizeNoise(days([100, 0, 100, 0, 100, 0, 100]), NOW)

    expect(result.baselineDays).toBe(6)
    expect(result.baseline).toBe(50)
    expect(result.ratio).toBe(2)
  })

  it('reports a silent last day', () => {
    const result = summarizeNoise(days([100, 100, 100, 100, 100, 100, 0]), NOW)

    expect(result.status).toBe('ok')
    expect(result.ratio).toBe(0)
    expect(result.label).toBe('Almost silent')
  })

  it('skips missing values', () => {
    const result = summarizeNoise(days([100, null, 100, null, 100, 100, 100]), NOW)

    expect(result.baselineDays).toBe(4)
    expect(result.ratio).toBe(1)
  })

  it('skips malformed points', () => {
    const series = [
      ...days([100, 100, 100, 100]),
      { date: 'yesterday', value: 5 },
      { date: '2031-03-08', value: Number.NaN },
      { date: '2031-03-07', value: -4 },
    ] as SeriesPoint[]
    const result = summarizeNoise(series, NOW)

    expect(result.status).toBe('ok')
    expect(result.value).toBe(100)
  })

  it('returns no-data for an empty series', () => {
    const result = summarizeNoise([], NOW)

    expect(result).toMatchObject({ status: 'no-data', ratio: null, baseline: null })
  })

  it('returns no-data when every day is zero', () => {
    const result = summarizeNoise(days([0, 0, 0, 0, 0, 0, 0]), NOW)

    expect(result.status).toBe('no-data')
    expect(result.ratio).toBeNull()
  })

  it('returns no-data when only the current day is present', () => {
    const result = summarizeNoise([{ date: '2031-03-10', value: 40 }], NOW)

    expect(result.status).toBe('no-data')
  })

  it('does not divide by zero when the first tracked day is the last day', () => {
    const result = summarizeNoise(days([0, 0, 0, 0, 0, 0, 80]), NOW)

    expect(result).toMatchObject({
      status: 'no-baseline',
      value: 80,
      baseline: null,
      baselineDays: 0,
      ratio: null,
    })
  })

  it('needs a minimum number of earlier days', () => {
    const few = summarizeNoise(days([0, 0, 0, 0, 100, 100, 300]), NOW)
    const enough = summarizeNoise(days([0, 0, 0, 100, 100, 100, 300]), NOW)

    expect(MIN_BASELINE_DAYS).toBe(3)
    expect(few.status).toBe('no-baseline')
    expect(few.ratio).toBeNull()
    expect(few.baselineDays).toBe(2)
    expect(enough.status).toBe('ok')
    expect(enough.ratio).toBe(3)
  })

  it('uses the UTC day, not the local day', () => {
    const justAfterMidnight = Date.UTC(2031, 2, 10, 0, 1)
    const result = summarizeNoise(days([100, 100, 100, 100, 100, 100, 100]), justAfterMidnight)

    expect(result.date).toBe('2031-03-09')
  })
})
