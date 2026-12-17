import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import type { NoiseResult } from '@/types'

import { Noise } from './Noise'

vi.mock('@getdashfy/ui', async () => {
  const actual = await vi.importActual('@getdashfy/ui')
  return {
    ...actual,
    useApiSubscription: vi.fn(),
  }
})

const { useApiSubscription } = await import('@getdashfy/ui')

const result: NoiseResult = {
  status: 'ok',
  date: '2031-03-09',
  value: 200,
  baseline: 100,
  baselineDays: 6,
  ratio: 2,
  label: 'Twice the usual noise',
  asset: { class: 'crypto', identifier: 'bitcoin', name: 'Bitcoin' },
}

const mockSubscription = (value: Partial<ReturnType<typeof useApiSubscription>>) => {
  vi.mocked(useApiSubscription).mockReturnValue({
    data: null,
    error: null,
    loading: false,
    lastUpdate: Date.now(),
    ...value,
  })
}

describe('Noise', () => {
  it('subscribes with class and symbol', () => {
    mockSubscription({ loading: true })

    render(<Noise class="crypto" symbol="BTC" />)

    expect(useApiSubscription).toHaveBeenLastCalledWith({
      api: 'assetfeed',
      endpoint: 'noise',
      params: { class: 'crypto', symbol: 'BTC' },
    })
  })

  it('renders the loading state', () => {
    mockSubscription({ loading: true })

    render(<Noise class="crypto" symbol="BTC" />)

    expect(screen.getByText('Noise')).toBeTruthy()
    expect(screen.getByText('BTC')).toBeTruthy()
    expect(screen.getByText('Loading...')).toBeTruthy()
  })

  it('renders the error state', () => {
    mockSubscription({ error: 'AssetFeed API error: Unknown asset' })

    render(<Noise class="crypto" symbol="BTC" />)

    expect(screen.getByText(/Unknown asset/i)).toBeTruthy()
  })

  it('renders the label, the day and the usual level', () => {
    mockSubscription({ data: result })

    render(<Noise class="crypto" symbol="BTC" />)

    expect(screen.getByTestId('noise-label').textContent).toBe('Twice the usual noise')
    expect(screen.getByText(/200 mentions on 2031-03-09, usually 100 a day/)).toBeTruthy()
    expect(screen.getByText('BTC - Bitcoin')).toBeTruthy()
  })

  it('uses a custom title', () => {
    mockSubscription({ data: result })

    render(<Noise class="crypto" symbol="BTC" title="Chatter" />)

    expect(screen.getByText('Chatter')).toBeTruthy()
  })

  it('shows the data source line with the default title', () => {
    mockSubscription({ data: result })

    render(<Noise class="crypto" symbol="BTC" />)

    expect(screen.getByText('Noise')).toBeTruthy()
    expect(screen.getByTestId('noise-source').textContent).toBe('Data: AssetFeed')
  })

  it('keeps the data source line with a custom title', () => {
    mockSubscription({ data: result })

    render(<Noise class="crypto" symbol="BTC" title="Chatter" />)

    expect(screen.getByText('Chatter')).toBeTruthy()
    expect(screen.getByTestId('noise-source').textContent).toBe('Data: AssetFeed')
  })

  it('keeps the data source line when there is no baseline', () => {
    mockSubscription({
      data: { ...result, status: 'no-baseline', baseline: null, baselineDays: 0, ratio: null },
    })

    render(<Noise class="crypto" symbol="BTC" title="Chatter" />)

    expect(screen.getByText('Data: AssetFeed')).toBeTruthy()
  })

  it('renders a result without a baseline', () => {
    mockSubscription({
      data: {
        ...result,
        status: 'no-baseline',
        baseline: null,
        baselineDays: 0,
        ratio: null,
        label: 'No usual level to compare with yet',
      },
    })

    render(<Noise class="crypto" symbol="BTC" />)

    expect(screen.getByTestId('noise-label').textContent).toBe('No usual level to compare with yet')
    expect(screen.getByText(/200 mentions on 2031-03-09$/)).toBeTruthy()
  })

  it('renders the empty state when there is no data', () => {
    mockSubscription({
      data: {
        ...result,
        status: 'no-data',
        date: '',
        value: 0,
        baseline: null,
        baselineDays: 0,
        ratio: null,
        label: 'No chatter data yet',
      },
    })

    render(<Noise class="stock" symbol="aapl" />)

    expect(screen.getByText('No chatter data yet for AAPL')).toBeTruthy()
  })
})
