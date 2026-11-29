import { describe, expect, it } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { h } from 'vue'
import { Grid, GridTable, CallbackDataProvider } from '../src/index'
import type { Column, LoadResult } from '../src/index'

interface TestItem {
  id: number
  name: string
}

const columns: Column<TestItem>[] = [{ key: 'name', label: 'Name' }]

function deferredProvider(): {
  provider: CallbackDataProvider<TestItem>
  resolve: (items: TestItem[]) => void
  reject: (error: Error) => void
} {
  const pending: Array<{ resolve: (result: LoadResult<TestItem>) => void; reject: (error: Error) => void }> = []
  const provider = new CallbackDataProvider<TestItem>({
    loadFn: () => new Promise<LoadResult<TestItem>>((resolve, reject) => { pending.push({ resolve, reject }) }),
  })
  return {
    provider,
    resolve: items => pending.shift()?.resolve({ items }),
    reject: error => pending.shift()?.reject(error),
  }
}

describe('Grid loaded-once state', () => {
  it.each([
    ['with the loader', true],
    ['without the loader', false],
  ])('shows no empty state before the first load has finished (%s)', async (_label, showLoader) => {
    const { provider, resolve } = deferredProvider()
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns, showLoader } })

    expect(wrapper.find('.grid-empty-row').exists()).toBe(false)
    await flushPromises()
    expect(wrapper.find('.grid-empty-row').exists()).toBe(false)
    expect(wrapper.attributes('data-loaded')).toBeUndefined()
    expect(wrapper.attributes('aria-busy')).toBe('true')

    resolve([])
    await flushPromises()

    expect(wrapper.find('.grid-empty-row').text()).toBe('No results found')
    expect(wrapper.attributes('data-loaded')).toBe('true')
    expect(wrapper.attributes('aria-busy')).toBe('false')
  })

  it('is busy from the first render, before the first load has started', () => {
    const { provider } = deferredProvider()
    const root = mount(Grid<TestItem>, { props: { dataProvider: provider, columns } })

    expect(provider.isLoading()).toBe(true)
    expect(root.attributes('aria-busy')).toBe('true')
    expect(root.attributes('data-loaded')).toBeUndefined()
  })

  it('counts a failed first load as finished', async () => {
    const { provider, reject } = deferredProvider()
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns } })
    await flushPromises()

    reject(new Error('boom'))
    await flushPromises()

    expect(wrapper.attributes('data-loaded')).toBe('true')
    expect(wrapper.attributes('aria-busy')).toBe('false')
    expect(wrapper.find('.grid-empty-row').exists()).toBe(true)
  })

  it('stays loaded during later reloads', async () => {
    const { provider, resolve } = deferredProvider()
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns, showLoader: false } })
    await flushPromises()
    resolve([])
    await flushPromises()

    void provider.refresh()
    await flushPromises()

    expect(wrapper.attributes('data-loaded')).toBe('true')
    expect(wrapper.attributes('aria-busy')).toBe('true')
    expect(wrapper.find('.grid-empty-row').exists()).toBe(true)
  })

  it('with autoLoad off and an idle provider it shows what the provider has right away', () => {
    const { provider } = deferredProvider()
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns, autoLoad: false } })

    expect(wrapper.attributes('data-loaded')).toBe('true')
    expect(wrapper.attributes('aria-busy')).toBe('false')
    expect(wrapper.find('.grid-empty-row').exists()).toBe(true)
  })

  it('with autoLoad off it waits for a load that is already running', async () => {
    const { provider, resolve } = deferredProvider()
    void provider.refresh()
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns, autoLoad: false, showLoader: false } })

    expect(wrapper.attributes('data-loaded')).toBeUndefined()
    expect(wrapper.find('.grid-empty-row').exists()).toBe(false)

    resolve([{ id: 1, name: 'Alice' }])
    await flushPromises()

    expect(wrapper.attributes('data-loaded')).toBe('true')
    expect(wrapper.findAll('tr.grid-row')).toHaveLength(1)
  })

  it('passes loaded to the #table slot', async () => {
    const { provider, resolve } = deferredProvider()
    const seen: boolean[] = []
    const wrapper = mount(Grid<TestItem>, {
      props: { dataProvider: provider, columns },
      slots: {
        table: (scope: { loaded: boolean }) => {
          seen.push(scope.loaded)
          return h('div', { class: 'custom-table' }, String(scope.loaded))
        },
      },
    })
    await flushPromises()
    expect(wrapper.find('.custom-table').text()).toBe('false')

    resolve([])
    await flushPromises()

    expect(wrapper.find('.custom-table').text()).toBe('true')
    expect(seen[0]).toBe(false)
  })
})

describe('GridTable loaded prop', () => {
  it('shows the empty state by default, as a standalone table has nothing to wait for', () => {
    const wrapper = mount(GridTable, { props: { columns, items: [] } })

    expect(wrapper.find('.grid-empty-row').exists()).toBe(true)
  })

  it('hides the empty state while loaded is false', async () => {
    const wrapper = mount(GridTable, { props: { columns, items: [], loaded: false } })
    expect(wrapper.find('.grid-empty-row').exists()).toBe(false)

    await wrapper.setProps({ loaded: true })

    expect(wrapper.find('.grid-empty-row').exists()).toBe(true)
  })
})
