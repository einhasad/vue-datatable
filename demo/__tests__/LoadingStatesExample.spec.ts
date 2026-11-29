import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import LoadingStatesExample from '../components/LoadingStatesExample.vue'
import { mountExample } from './helpers'

type Wrapper = ReturnType<typeof mountExample>['wrapper']

async function serverAnswers(): Promise<void> {
  await vi.advanceTimersByTimeAsync(600)
  await flushPromises()
}

function invoiceIds(wrapper: Wrapper): string[] {
  return wrapper.findAll('tbody tr.grid-row').map(row => row.findAll('td')[0].text())
}

function serverReads(wrapper: Wrapper): string[] {
  return wrapper.findAll('tbody tr.grid-row').map(row => row.findAll('td')[3].text())
}

describe('LoadingStatesExample', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows the loading row for the first load, then the first page', async () => {
    const { wrapper } = mountExample(LoadingStatesExample)
    await flushPromises()
    expect(wrapper.find('tr.grid-loading-row').exists()).toBe(true)
    expect(wrapper.find('.grid-empty-row').exists()).toBe(false)

    await serverAnswers()

    expect(invoiceIds(wrapper)).toEqual(['1001', '1002', '1003', '1004', '1005', '1006'])
    expect(wrapper.find('.grid').attributes('data-loaded')).toBe('true')
  })

  it('keeps the rows under the overlay while the next page loads', async () => {
    const { wrapper } = mountExample(LoadingStatesExample)
    await flushPromises()
    await serverAnswers()

    await wrapper.findAll('.grid-pagination-page-number')[1].trigger('click')
    await flushPromises()

    expect(invoiceIds(wrapper)).toHaveLength(6)
    expect(wrapper.find('.grid-overlay').classes()).toContain('grid-overlay--active')
    expect(wrapper.find('.ls-overlay').text()).toBe('Refreshing…')

    await serverAnswers()

    expect(invoiceIds(wrapper)[0]).toBe('1007')
    expect(wrapper.find('.grid-overlay').classes()).not.toContain('grid-overlay--active')
    expect(wrapper.find('.ls-overlay').exists()).toBe(false)
  })

  it('reloads from the Reload button without dropping the rows', async () => {
    const { wrapper } = mountExample(LoadingStatesExample)
    await flushPromises()
    await serverAnswers()

    await wrapper.get('[data-action="reload"]').trigger('click')
    await flushPromises()

    expect(invoiceIds(wrapper)).toHaveLength(6)
    expect(wrapper.find('.grid').attributes('aria-busy')).toBe('true')

    await serverAnswers()
    expect(wrapper.find('.grid').attributes('aria-busy')).toBe('false')
  })

  it('refreshes silently: no overlay, not busy, the rows swap when the server has answered', async () => {
    const { wrapper } = mountExample(LoadingStatesExample)
    await flushPromises()
    await serverAnswers()
    const firstRead = serverReads(wrapper)
    expect(new Set(firstRead).size).toBe(1)

    await wrapper.get('[data-action="silent-refresh"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('.grid-overlay').classes()).not.toContain('grid-overlay--active')
    expect(wrapper.find('.grid').attributes('aria-busy')).toBe('false')
    expect(serverReads(wrapper)).toEqual(firstRead)

    await serverAnswers()

    expect(serverReads(wrapper)).toEqual(firstRead.map(read => String(Number(read) + 1)))
    expect(invoiceIds(wrapper)).toEqual(['1001', '1002', '1003', '1004', '1005', '1006'])
  })
})
