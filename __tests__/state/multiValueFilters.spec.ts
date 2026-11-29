import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createRouter, createMemoryHistory, type Router } from 'vue-router'
import { flushPromises } from '@vue/test-utils'
import { InMemoryStateProvider } from '../../src/state/InMemoryStateProvider'
import { QueryParamsStateProvider } from '../../src/state/QueryParamsStateProvider'
import { HashStateProvider } from '../../src/state/HashStateProvider'
import { LocalStorageStateProvider } from '../../src/state/LocalStorageStateProvider'
import type { StateProvider } from '../../src/state/StateProvider'

async function routerAt(url: string): Promise<Router> {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: { render: () => null } }],
  })
  await router.push(url)
  return router
}

const providers: Array<[string, () => Promise<StateProvider>]> = [
  ['InMemoryStateProvider', async () => new InMemoryStateProvider()],
  ['QueryParamsStateProvider', async () => new QueryParamsStateProvider({ router: await routerAt('/') })],
  ['HashStateProvider', async () => new HashStateProvider({ router: await routerAt('/') })],
  ['LocalStorageStateProvider', async () => new LocalStorageStateProvider()],
]

describe.each(providers)('multi-value filters in %s', (_name, create) => {
  let provider: StateProvider

  beforeEach(async () => {
    provider = await create()
  })

  it('keeps every value of an array filter', () => {
    provider.setFilter('status', ['active', 'pending'])

    expect(provider.getFilter('status')).toEqual(['active', 'pending'])
    expect(provider.getAllFilters()).toEqual({ status: ['active', 'pending'] })
    expect(provider.state.filters.status).toEqual(['active', 'pending'])
  })

  it('keeps a string filter a string', () => {
    provider.setFilter('name', 'Alice')

    expect(provider.getFilter('name')).toBe('Alice')
  })

  it('stores a one-value array as that value', () => {
    provider.setFilter('status', ['active'])

    expect(provider.getFilter('status')).toBe('active')
  })

  it.each([
    ['an empty array', []],
    ['an array of empty strings', ['', '']],
  ])('clears the filter on %s', (_label, value) => {
    provider.setFilter('status', ['active', 'pending'])

    provider.setFilter('status', value)

    expect(provider.getFilter('status')).toBeNull()
    expect(provider.getAllFilters()).toEqual({})
  })

  it('keeps an empty entry inside a range so positions stay meaningful', () => {
    provider.setFilter('created', ['2026-01-01', ''])

    expect(provider.getFilter('created')).toEqual(['2026-01-01', ''])
  })

  it('reads and writes arrays through getValue, setValue and getAllValues', () => {
    provider.setValue('tags', ['a', 'b'])

    expect(provider.getValue('tags')).toEqual(['a', 'b'])
    expect(provider.getAllValues()).toEqual({ tags: ['a', 'b'] })
  })

  it('does not let a caller change stored state through the array it passed in or got back', () => {
    const passed = ['active', 'pending']
    provider.setFilter('status', passed)

    passed.push('closed')
    ;(provider.getFilter('status') as string[]).push('archived')
    ;(provider.getAllFilters().status as string[]).push('deleted')

    expect(provider.getFilter('status')).toEqual(['active', 'pending'])
  })
})

describe('QueryParamsStateProvider multi-value URLs', () => {
  it('reads every value of a repeated query param', async () => {
    const router = await routerAt('/?search-status=active&search-status=pending&search-name=Alice')
    const provider = new QueryParamsStateProvider({ router })

    expect(provider.getAllFilters()).toEqual({ status: ['active', 'pending'], name: 'Alice' })
  })

  it('keeps the whole array when it re-syncs from the URL after navigation', async () => {
    const router = await routerAt('/?search-name=Alice')
    const provider = new QueryParamsStateProvider({ router })

    await router.push('/?search-created=2026-01-01&search-created=2026-01-31')

    expect(provider.getFilter('created')).toEqual(['2026-01-01', '2026-01-31'])
    expect(provider.getFilter('name')).toBeNull()
  })

  it('writes an array as a repeated query param', async () => {
    const router = await routerAt('/?other=keep')
    const provider = new QueryParamsStateProvider({ router })

    provider.setFilter('status', ['active', 'pending'])
    await flushPromises()

    expect(router.currentRoute.value.fullPath).toBe('/?other=keep&search-status=active&search-status=pending')
  })

  it('round-trips a multi-value URL byte-identical', async () => {
    const url = '/?search-status=active&search-status=pending&search-sort=-name'
    const router = await routerAt(url)
    const provider = new QueryParamsStateProvider({ router })

    for (const [key, value] of Object.entries(provider.getAllFilters())) provider.setFilter(key, value)
    await flushPromises()

    expect(router.currentRoute.value.fullPath).toBe(url)
  })

  it('reads the same value after a reload as before it', async () => {
    const router = await routerAt('/')
    const provider = new QueryParamsStateProvider({ router })
    provider.setFilter('one', ['only'])
    provider.setFilter('range', ['2026-01-01', ''])
    await flushPromises()
    const beforeReload = provider.getAllFilters()

    const reloaded = new QueryParamsStateProvider({ router: await routerAt(router.currentRoute.value.fullPath) })

    expect(reloaded.getAllFilters()).toEqual(beforeReload)
  })

  it('does not rewrite an unchanged array filter when another param changes', async () => {
    const router = await routerAt('/?search-status=active&search-status=pending')
    const provider = new QueryParamsStateProvider({ router })
    const before = JSON.stringify(provider.state.filters)

    await router.push('/?search-status=active&search-status=pending&unrelated=1')

    expect(JSON.stringify(provider.state.filters)).toBe(before)
  })

  it('removes the repeated param on clearFilter', async () => {
    const router = await routerAt('/?search-status=active&search-status=pending&other=keep')
    const provider = new QueryParamsStateProvider({ router })

    provider.clearFilter('status')
    await flushPromises()

    expect(router.currentRoute.value.fullPath).toBe('/?other=keep')
  })
})

describe('HashStateProvider multi-value URLs', () => {
  it('reads every value of a repeated hash param', async () => {
    const router = await routerAt('/#search-status=active&search-status=pending&search-name=Alice')
    const provider = new HashStateProvider({ router })

    expect(provider.getAllFilters()).toEqual({ status: ['active', 'pending'], name: 'Alice' })
  })

  it('writes an array as a repeated hash param and reads it back after a reload', async () => {
    const router = await routerAt('/')
    const provider = new HashStateProvider({ router })

    provider.setFilter('status', ['a&b', 'c=d'])
    provider.setSort('name', 'desc')
    await flushPromises()

    const reloaded = new HashStateProvider({ router: await routerAt(router.currentRoute.value.fullPath) })
    expect(reloaded.getFilter('status')).toEqual(['a&b', 'c=d'])
    expect(reloaded.getSort()).toEqual({ field: 'name', order: 'desc' })
  })

  it('round-trips a multi-value hash byte-identical', async () => {
    const url = '/#search-status=active&search-status=pending&search-sort=name'
    const router = await routerAt(url)
    const provider = new HashStateProvider({ router })

    for (const [key, value] of Object.entries(provider.getAllFilters())) provider.setFilter(key, value)
    await flushPromises()

    expect(router.currentRoute.value.fullPath).toBe(url)
  })

  it('keeps the whole array when it re-syncs from the hash after navigation', async () => {
    const router = await routerAt('/')
    const provider = new HashStateProvider({ router })

    await router.push('/#search-created=2026-01-01&search-created=2026-01-31')

    expect(provider.getFilter('created')).toEqual(['2026-01-01', '2026-01-31'])
  })
})

describe('LocalStorageStateProvider multi-value storage', () => {
  it('persists an array filter and reads it back', () => {
    const provider = new LocalStorageStateProvider({ storageKey: 'multi' })
    provider.setFilter('status', ['active', 'pending'])
    provider.setFilter('name', 'Alice')

    expect(localStorage.getItem('multi')).toBe('{"filters":{"status":["active","pending"],"name":"Alice"}}')
    expect(new LocalStorageStateProvider({ storageKey: 'multi' }).getAllFilters())
      .toEqual({ status: ['active', 'pending'], name: 'Alice' })
  })

  it('round-trips a stored multi-value payload byte-identical', () => {
    const payload = '{"filters":{"status":["active","pending"],"page":"2"},"sort":{"field":"name","order":"desc"}}'
    localStorage.setItem('multi', payload)
    const provider = new LocalStorageStateProvider({ storageKey: 'multi' })

    provider.setValue('roundtrip-probe', 'x')
    provider.deleteValue('roundtrip-probe')

    expect(localStorage.getItem('multi')).toBe(payload)
  })

  it('keeps only the string entries of a stored array', () => {
    localStorage.setItem('multi', JSON.stringify({ filters: { status: ['active', 3, null, 'pending'], broken: [1, 2] } }))

    const provider = new LocalStorageStateProvider({ storageKey: 'multi' })

    expect(provider.getAllFilters()).toEqual({ status: ['active', 'pending'] })
  })
})

describe('Grid with a multi-value filter', () => {
  it('reloads once per change of an array filter and not when the same values are set again', async () => {
    const { mount } = await import('@vue/test-utils')
    const { Grid, CallbackDataProvider } = await import('../../src/index')
    const stateProvider = new InMemoryStateProvider()
    const loadFn = vi.fn().mockResolvedValue({ items: [] })
    const dataProvider = new CallbackDataProvider({ loadFn, stateProvider })
    mount(Grid as never, { props: { dataProvider, columns: [{ key: 'name', label: 'Name' }] } as never })
    await flushPromises()
    expect(loadFn).toHaveBeenCalledTimes(1)

    stateProvider.setFilter('status', ['active', 'pending'])
    await flushPromises()
    expect(loadFn).toHaveBeenCalledTimes(2)
    expect(loadFn.mock.calls[1][0]).toEqual({ sortOrder: null, searchParams: { status: ['active', 'pending'] } })

    stateProvider.setFilter('status', ['active', 'pending'])
    await flushPromises()
    expect(loadFn).toHaveBeenCalledTimes(2)

    stateProvider.setFilter('status', ['active', 'closed'])
    await flushPromises()
    expect(loadFn).toHaveBeenCalledTimes(3)
  })
})
