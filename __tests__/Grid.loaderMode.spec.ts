import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount, flushPromises } from '@vue/test-utils'
import { h } from 'vue'
import { Grid, GridTable, CallbackDataProvider } from '../src/index'
import type { Column, LoadResult } from '../src/index'

interface TestItem {
  id: number
  name: string
}

const items: TestItem[] = [{ id: 1, name: 'Alice' }, { id: 2, name: 'Bob' }]
const columns: Column<TestItem>[] = [{ key: 'name', label: 'Name', footer: rows => `Total ${rows.length}` }]

describe('GridTable loaderMode', () => {
  it('replaces the rows with the loading row by default', () => {
    const wrapper = mount(GridTable, { props: { columns, items, loading: true } })

    expect(wrapper.find('tr.grid-loading-row').exists()).toBe(true)
    expect(wrapper.findAll('tr.grid-row')).toHaveLength(0)
    expect(wrapper.find('tfoot').exists()).toBe(false)
    expect(wrapper.find('.grid-overlay').exists()).toBe(false)
    expect(wrapper.find('.grid-table-wrapper').classes()).not.toContain('grid-table-wrapper--overlay')
  })

  it('overlay keeps rows and footer on screen under an active overlay while loading', () => {
    const wrapper = mount(GridTable, { props: { columns, items, loading: true, loaderMode: 'overlay' } })

    expect(wrapper.findAll('tr.grid-row')).toHaveLength(2)
    expect(wrapper.find('tfoot tr.grid-footer-row').text()).toBe('Total 2')
    expect(wrapper.find('tr.grid-loading-row').exists()).toBe(false)
    const overlay = wrapper.find('.grid-table-wrapper > .grid-overlay')
    expect(overlay.classes()).toContain('grid-overlay--active')
    expect(overlay.attributes('role')).toBeUndefined()
    expect(overlay.attributes('data-qa')).toBe('grid-overlay')
    expect(overlay.text()).toBe('Loading...')
    expect(wrapper.find('.grid-table-wrapper').classes()).toContain('grid-table-wrapper--overlay')
  })

  it('overlay is present but inactive and silent while idle', () => {
    const wrapper = mount(GridTable, { props: { columns, items, loading: false, loaderMode: 'overlay' } })

    const overlay = wrapper.find('.grid-overlay')
    expect(overlay.exists()).toBe(true)
    expect(overlay.classes()).not.toContain('grid-overlay--active')
    expect(overlay.text()).toBe('')
  })

  it('overlay falls back to the loading row when there are no rows to keep', () => {
    const wrapper = mount(GridTable, { props: { columns, items: [], loading: true, loaderMode: 'overlay' } })

    expect(wrapper.find('tr.grid-loading-row').exists()).toBe(true)
    expect(wrapper.find('.grid-overlay').classes()).not.toContain('grid-overlay--active')
    expect(wrapper.find('.grid-empty-row').exists()).toBe(false)
  })

  it('showLoader false turns the overlay off as well', () => {
    const wrapper = mount(GridTable, { props: { columns, items, loading: true, loaderMode: 'overlay', showLoader: false } })

    expect(wrapper.findAll('tr.grid-row')).toHaveLength(2)
    expect(wrapper.find('.grid-overlay').classes()).not.toContain('grid-overlay--active')
  })

  it('renders the #overlay slot with the loading flag', async () => {
    const wrapper = mount(GridTable, {
      props: { columns, items, loading: false, loaderMode: 'overlay' },
      slots: { overlay: (scope: { loading: boolean }) => h('span', { class: 'my-spinner' }, scope.loading ? 'busy' : 'idle') },
    })
    expect(wrapper.find('.grid-overlay .my-spinner').text()).toBe('idle')

    await wrapper.setProps({ loading: true })

    expect(wrapper.find('.grid-overlay .my-spinner').text()).toBe('busy')
  })
})

describe('Grid loaderMode', () => {
  function deferredProvider(): { provider: CallbackDataProvider<TestItem>; resolveNext: (rows: TestItem[]) => void } {
    const pending: Array<(result: LoadResult<TestItem>) => void> = []
    const provider = new CallbackDataProvider<TestItem>({
      loadFn: () => new Promise<LoadResult<TestItem>>(resolve => { pending.push(resolve) }),
    })
    return { provider, resolveNext: rows => pending.shift()?.({ items: rows }) }
  }

  it('keeps the rows during a reload in overlay mode and forwards the #overlay slot', async () => {
    const { provider, resolveNext } = deferredProvider()
    const wrapper = mount(Grid<TestItem>, {
      props: { dataProvider: provider, columns, loaderMode: 'overlay' },
      slots: { overlay: (scope: { loading: boolean }) => h('span', { class: 'my-spinner' }, String(scope.loading)) },
    })
    await flushPromises()
    expect(wrapper.find('tr.grid-loading-row').exists()).toBe(true)

    resolveNext(items)
    await flushPromises()
    expect(wrapper.findAll('tr.grid-row')).toHaveLength(2)
    expect(wrapper.find('.my-spinner').text()).toBe('false')

    void provider.refresh()
    await flushPromises()

    expect(wrapper.findAll('tr.grid-row')).toHaveLength(2)
    expect(wrapper.find('tr.grid-loading-row').exists()).toBe(false)
    expect(wrapper.find('.grid-overlay').classes()).toContain('grid-overlay--active')
    expect(wrapper.find('.my-spinner').text()).toBe('true')

    resolveNext([items[0]])
    await flushPromises()
    expect(wrapper.findAll('tr.grid-row')).toHaveLength(1)
    expect(wrapper.find('.grid-overlay').classes()).not.toContain('grid-overlay--active')
  })

  it('replaces the rows during a reload by default', async () => {
    const { provider, resolveNext } = deferredProvider()
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: provider, columns } })
    await flushPromises()
    resolveNext(items)
    await flushPromises()

    void provider.refresh()
    await flushPromises()

    expect(wrapper.findAll('tr.grid-row')).toHaveLength(0)
    expect(wrapper.find('tr.grid-loading-row').exists()).toBe(true)
    expect(wrapper.find('.grid-overlay').exists()).toBe(false)
  })
})

describe('overlay backdrop in the default stylesheet', () => {
  const css = readFileSync(resolve(__dirname, '../src/grid-default-styles.css'), 'utf8')

  it('has a plain colour and mixes the table background only where color-mix is supported', () => {
    const plain = css.indexOf('background-color: var(--grid-overlay-bg, rgba(255, 255, 255, 0.65));')
    const supports = css.indexOf('@supports (color: color-mix(in srgb, #fff 65%, transparent))')
    const mixed = css.indexOf('background-color: var(--grid-overlay-bg, color-mix(in srgb, var(--grid-table-bg) 65%, transparent));')

    expect(plain).toBeGreaterThan(-1)
    expect(supports).toBeGreaterThan(plain)
    expect(mixed).toBeGreaterThan(supports)
    expect(css.match(/color-mix\(/g)).toHaveLength(2)
  })
})
