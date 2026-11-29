import { describe, expect, it } from 'vitest'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { h } from 'vue'
import { Grid, GridTable, CallbackDataProvider } from '../src/index'
import type { Column, LoadResult } from '../src/index'

interface TestItem {
  id: number
  name: string
}

const items: TestItem[] = [{ id: 1, name: 'Alice' }, { id: 2, name: 'Bob' }]
const columns: Column<TestItem>[] = [{ key: 'name', label: 'Name' }]
const loaderModes = ['replace', 'overlay'] as const

function statusElements(wrapper: VueWrapper): Element[] {
  return wrapper.findAll('[role="status"]').map(region => region.element)
}

describe('GridTable loading status', () => {
  it.each(loaderModes)('keeps one empty status element next to the table while idle (%s)', (loaderMode) => {
    const wrapper = mount(GridTable, { props: { columns, items, loaderMode } })

    const status = wrapper.find('.grid-table-wrapper > .grid-status')
    expect(statusElements(wrapper as VueWrapper)).toEqual([status.element])
    expect(status.text()).toBe('')
  })

  it.each(loaderModes)('puts the loading text into that element when a load starts and takes it out when it ends (%s)', async (loaderMode) => {
    const wrapper = mount(GridTable, { props: { columns, items, loaderMode } })
    const status = wrapper.find('.grid-status').element

    await wrapper.setProps({ loading: true })
    expect(statusElements(wrapper as VueWrapper)).toEqual([status])
    expect(status.textContent).toBe('Loading...')

    await wrapper.setProps({ loading: false })
    expect(statusElements(wrapper as VueWrapper)).toEqual([status])
    expect(status.textContent).toBe('')
  })

  it('announces the loading row that overlay mode shows while there are no rows to keep', async () => {
    const wrapper = mount(GridTable, { props: { columns, items: [], loaderMode: 'overlay' } })

    await wrapper.setProps({ loading: true })

    expect(wrapper.find('tr.grid-loading-row').exists()).toBe(true)
    expect(wrapper.find('.grid-status').text()).toBe('Loading...')
  })

  it('leaves the loading row and the overlay without a live region of their own', () => {
    const row = mount(GridTable, { props: { columns, items, loading: true } })
    const overlay = mount(GridTable, { props: { columns, items, loading: true, loaderMode: 'overlay' } })

    expect(row.find('.grid-loader').attributes('role')).toBeUndefined()
    expect(overlay.find('.grid-overlay').attributes('role')).toBeUndefined()
  })

  it('says nothing with showLoader false', () => {
    const wrapper = mount(GridTable, { props: { columns, items, loading: true, showLoader: false } })

    expect(wrapper.find('.grid-status').text()).toBe('')
  })

  it('takes its text from loadingText, like the default loader and the default overlay label', () => {
    const row = mount(GridTable, { props: { columns, items, loading: true, loadingText: 'Lädt...' } })
    const overlay = mount(GridTable, { props: { columns, items, loading: true, loaderMode: 'overlay', loadingText: 'Lädt...' } })

    expect(row.find('.grid-loader').text()).toBe('Lädt...')
    expect(row.find('.grid-status').text()).toBe('Lädt...')
    expect(overlay.find('.grid-overlay__label').text()).toBe('Lädt...')
    expect(overlay.find('.grid-status').text()).toBe('Lädt...')
  })

  it('announces loadingText when #loader and #overlay draw a spinner without text', () => {
    const spinner = (): ReturnType<typeof h> => h('i', { class: 'spinner' })
    const row = mount(GridTable, { props: { columns, items, loading: true }, slots: { loader: spinner } })
    const overlay = mount(GridTable, { props: { columns, items, loading: true, loaderMode: 'overlay' }, slots: { overlay: spinner } })

    expect(row.find('.grid-loader .spinner').exists()).toBe(true)
    expect(row.find('.grid-status').text()).toBe('Loading...')
    expect(overlay.find('.grid-overlay .spinner').exists()).toBe(true)
    expect(overlay.find('.grid-status').text()).toBe('Loading...')
  })

  it('is out of sight by its own style, so it needs no stylesheet', () => {
    const wrapper = mount(GridTable, { props: { columns, items } })

    const style = (wrapper.find('.grid-status').element as HTMLElement).style
    expect({ position: style.position, width: style.width, height: style.height, overflow: style.overflow })
      .toEqual({ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden' })
  })
})

describe('Grid loading status', () => {
  function deferredProvider(): { provider: CallbackDataProvider<TestItem>; answer: (rows: TestItem[]) => void } {
    const pending: Array<(result: LoadResult<TestItem>) => void> = []
    const provider = new CallbackDataProvider<TestItem>({
      loadFn: () => new Promise<LoadResult<TestItem>>(resolve => { pending.push(resolve) }),
    })
    return { provider, answer: rows => pending.shift()?.({ items: rows }) }
  }

  it.each(loaderModes)('announces a reload in the element that was there before it started (%s)', async (loaderMode) => {
    const { provider, answer } = deferredProvider()
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns, loaderMode, loadingText: 'Loading users' } })
    await flushPromises()
    answer(items)
    await flushPromises()
    const status = wrapper.find('.grid-status').element
    expect(status.textContent).toBe('')

    void provider.refresh()
    await flushPromises()

    expect(statusElements(wrapper as VueWrapper)).toEqual([status])
    expect(status.textContent).toBe('Loading users')

    answer(items)
    await flushPromises()

    expect(status.textContent).toBe('')
  })

  it('says nothing during a silent refresh', async () => {
    const { provider, answer } = deferredProvider()
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns } })
    await flushPromises()
    answer(items)
    await flushPromises()

    void provider.refresh({ silent: true })
    await flushPromises()

    expect(wrapper.find('.grid-status').text()).toBe('')
  })
})
