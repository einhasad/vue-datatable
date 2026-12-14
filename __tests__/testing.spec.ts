import { describe, it, expect, afterEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineComponent, h, nextTick } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import {
  createMockRouter,
  installIntersectionObserverMock,
  intersectionObserversOf,
  resetIntersectionObservers,
  triggerIntersection,
  waitForGridLoaded
} from '../src/testing'
import {
  CallbackDataProvider,
  Grid,
  HashStateProvider,
  QueryParamsStateProvider,
  ScrollPagination,
  useInfiniteScroll,
  type Column,
  type LoadResult
} from '../src/index'

interface Row {
  id: number
}

const columns: Column<Row>[] = [{ key: 'id', label: 'ID' }]

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

describe('testing: package entry', () => {
  const manifest = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf8')) as {
    exports: Record<string, Record<string, string>>
    dependencies?: Record<string, string>
    peerDependencies?: Record<string, string>
  }

  it('is exported as ./testing with types first', () => {
    expect(Object.entries(manifest.exports['./testing'])).toEqual([
      ['types', './dist/testing/index.d.ts'],
      ['import', './dist/testing.js'],
      ['require', './dist/testing.cjs']
    ])
  })

  it('imports vue and the library types only, no test runner', () => {
    const source = readFileSync(resolve(__dirname, '../src/testing/index.ts'), 'utf8')
    const imported = [...source.matchAll(/from '([^']+)'/g)].map(match => match[1])

    expect(imported).toEqual(['vue', '../types'])
    expect(Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies })).toEqual(['vue'])
  })
})

describe('testing: createMockRouter', () => {
  it('starts at the given query and hash', () => {
    const router = createMockRouter({ 'search-status': 'open', dropped: undefined }, '#grid')

    expect(router.currentRoute.value).toEqual({ path: '/', query: { 'search-status': 'open' }, hash: '#grid' })
    expect(router.replaced).toEqual([])
  })

  it('applies replace() to currentRoute at once and records the location', () => {
    const router = createMockRouter()
    const location = { path: '/orders', query: { page: '2', gone: undefined }, hash: '#top' }

    router.replace(location)

    expect(router.currentRoute.value).toEqual({ path: '/orders', query: { page: '2' }, hash: '#top' })
    expect(router.replaced).toEqual([location])
  })

  it('clears the hash when a location has none, like vue-router', () => {
    const router = createMockRouter({}, '#old')

    router.replace({ path: '/', query: {} })

    expect(router.currentRoute.value.hash).toBe('')
  })

  it('carries the filters of a QueryParamsStateProvider', () => {
    const router = createMockRouter({ 'search-status': 'open' })
    const state = new QueryParamsStateProvider({ router })

    expect(state.getFilter('status')).toBe('open')
    state.setFilter('owner', ['7', '9'])

    expect(router.currentRoute.value.query).toEqual({ 'search-status': 'open', 'search-owner': ['7', '9'] })
    expect(router.replaced).toHaveLength(1)
  })

  it('lets a test navigate from outside by assigning currentRoute', async () => {
    const router = createMockRouter()
    const state = new QueryParamsStateProvider({ router })

    router.currentRoute.value = { path: '/', query: { 'search-status': 'closed' }, hash: '' }
    await nextTick()

    expect(state.getFilter('status')).toBe('closed')
  })

  it('carries the state of a HashStateProvider', () => {
    const router = createMockRouter()
    const state = new HashStateProvider({ router })

    state.setFilter('status', 'open')

    expect(router.currentRoute.value.hash).toContain('status=open')
  })

  it('can be spied on with the test runner', () => {
    const router = createMockRouter()
    const replace = vi.spyOn(router, 'replace')

    new QueryParamsStateProvider({ router }).setFilter('status', 'open')

    expect(replace).toHaveBeenCalledOnce()
    expect(router.currentRoute.value.query).toEqual({ 'search-status': 'open' })
  })
})

describe('testing: IntersectionObserver mock', () => {
  let uninstall: (() => void) | undefined

  afterEach(() => {
    uninstall?.()
    uninstall = undefined
  })

  function observed(callback: IntersectionObserverCallback): { element: HTMLElement, observer: IntersectionObserver } {
    const element = document.createElement('div')
    const observer = new IntersectionObserver(callback, { rootMargin: '100px' })
    observer.observe(element)
    return { element, observer }
  }

  it('calls the observer of an element with an intersecting entry', () => {
    uninstall = installIntersectionObserverMock()
    const callback = vi.fn()
    const { element, observer } = observed(callback)

    expect(triggerIntersection(element)).toBe(1)

    const [entries, passedObserver] = callback.mock.calls[0] as [IntersectionObserverEntry[], IntersectionObserver]
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ target: element, isIntersecting: true, intersectionRatio: 1 })
    expect(passedObserver).toBe(observer)
    expect(observer.rootMargin).toBe('100px')
  })

  it('reports an element that left the viewport', () => {
    uninstall = installIntersectionObserverMock()
    const callback = vi.fn()
    const { element } = observed(callback)

    triggerIntersection(element, false)

    expect(callback.mock.calls[0][0][0]).toMatchObject({ isIntersecting: false, intersectionRatio: 0 })
  })

  it('reaches observed elements inside the target', () => {
    uninstall = installIntersectionObserverMock()
    const callback = vi.fn()
    const { element } = observed(callback)
    const parent = document.createElement('section')
    parent.appendChild(element)

    expect(triggerIntersection(parent)).toBe(1)
    expect(callback.mock.calls[0][0][0].target).toBe(element)
  })

  it('leaves other elements, unobserved elements and disconnected observers alone', () => {
    uninstall = installIntersectionObserverMock()
    const callback = vi.fn()
    const first = observed(callback)
    const second = observed(callback)
    const third = observed(callback)

    second.observer.unobserve(second.element)
    third.observer.disconnect()

    expect(triggerIntersection(document.createElement('div'))).toBe(0)
    expect(triggerIntersection(second.element)).toBe(0)
    expect(triggerIntersection(third.element)).toBe(0)
    expect(triggerIntersection(first.element)).toBe(1)
    expect(callback).toHaveBeenCalledOnce()
    expect(first.observer.takeRecords()).toEqual([])
  })

  it('forgets earlier observers after resetIntersectionObservers', () => {
    uninstall = installIntersectionObserverMock()
    const callback = vi.fn()
    const { element } = observed(callback)

    resetIntersectionObservers()

    expect(triggerIntersection(element)).toBe(0)
    expect(callback).not.toHaveBeenCalled()
  })

  it('records the root and rootMargin it was created with', () => {
    uninstall = installIntersectionObserverMock()
    const root = document.createElement('div')

    const observer = new IntersectionObserver(vi.fn(), { root, rootMargin: '50px' })

    expect(observer.root).toBe(root)
    expect(observer.rootMargin).toBe('50px')
    expect(new IntersectionObserver(vi.fn()).root).toBeNull()
  })

  it('intersectionObserversOf finds the observers of an element or of elements inside it', () => {
    uninstall = installIntersectionObserverMock()
    const first = observed(vi.fn())
    const second = observed(vi.fn())
    const parent = document.createElement('section')
    parent.appendChild(first.element)
    second.observer.disconnect()

    expect(intersectionObserversOf(first.element)).toEqual([first.observer])
    expect(intersectionObserversOf(parent)).toEqual([first.observer])
    expect(intersectionObserversOf(second.element)).toEqual([])
  })

  it('puts the previous IntersectionObserver back', () => {
    const previous = globalThis.IntersectionObserver
    const restore = installIntersectionObserverMock()
    expect(globalThis.IntersectionObserver).not.toBe(previous)

    restore()

    expect(globalThis.IntersectionObserver).toBe(previous)
  })

  it('drives ScrollPagination: a sentinel in view asks for more', async () => {
    uninstall = installIntersectionObserverMock()
    const wrapper = mount(ScrollPagination, {
      props: { pagination: { hasMore: () => true }, loading: false },
      attachTo: document.body
    })

    triggerIntersection(wrapper.element)
    await nextTick()

    expect(wrapper.emitted('loadMore')).toHaveLength(1)
    wrapper.unmount()
  })

  it('shows that a failed page is not requested again while the sentinel stays in view', async () => {
    uninstall = installIntersectionObserverMock()
    const loadFn = vi.fn<(page: number) => Promise<LoadResult<Row>>>()
      .mockResolvedValueOnce({ items: [{ id: 1 }, { id: 2 }], pagination: { totalItems: 6 } })
      .mockRejectedValueOnce(new Error('page 2 is down'))
      .mockResolvedValue({ items: [{ id: 3 }, { id: 4 }], pagination: { totalItems: 6 } })
    const source = new CallbackDataProvider<Row>({
      loadFn: (_options, _keyset, offset) => loadFn(offset?.page ?? 1),
      offsetPaginationFn: () => {}
    })
    const List = defineComponent({
      setup() {
        const scroll = useInfiniteScroll(source, { mode: 'offset', pageSize: 2 })
        return () => h('div', [
          h(Grid as never, { dataProvider: scroll.dataProvider, columns }),
          h(ScrollPagination, {
            pagination: scroll.pagination,
            loading: scroll.loading.value || scroll.loadingMore.value,
            onLoadMore: scroll.loadMore
          }),
          h('button', { 'data-qa': 'retry', onClick: scroll.retry }, 'Retry')
        ])
      }
    })
    const wrapper = mount(List, { attachTo: document.body })
    await waitForGridLoaded(wrapper.element)
    const sentinel = wrapper.find('.grid-scroll-sentinel').element

    triggerIntersection(sentinel)
    await flushPromises()
    triggerIntersection(sentinel)
    triggerIntersection(sentinel)
    await flushPromises()

    expect(loadFn).toHaveBeenCalledTimes(2)
    expect(wrapper.findAll('tbody tr.grid-row')).toHaveLength(2)

    await wrapper.find('[data-qa="retry"]').trigger('click')
    await flushPromises()

    expect(loadFn).toHaveBeenCalledTimes(3)
    expect(wrapper.findAll('tbody tr.grid-row')).toHaveLength(4)
    wrapper.unmount()
  })
})

describe('testing: waitForGridLoaded', () => {
  function gridWith(load: () => Promise<LoadResult<Row>>) {
    const provider = new CallbackDataProvider<Row>({ loadFn: load })
    const wrapper = mount(Grid as never, { props: { dataProvider: provider, columns }, attachTo: document.body })
    return { provider, wrapper }
  }

  it('resolves once the first load of the Grid has finished', async () => {
    const response = deferred<LoadResult<Row>>()
    const { wrapper } = gridWith(() => response.promise)
    let loaded = false
    const waiting = waitForGridLoaded(wrapper.element).then(() => { loaded = true })

    await flushPromises()
    expect(loaded).toBe(false)

    response.resolve({ items: [{ id: 1 }] })
    await waiting

    expect(wrapper.findAll('tbody tr.grid-row')).toHaveLength(1)
    wrapper.unmount()
  })

  it('resolves at once for a Grid that is already loaded', async () => {
    const { wrapper } = gridWith(() => Promise.resolve({ items: [{ id: 1 }] }))
    await flushPromises()

    await expect(waitForGridLoaded(wrapper.element)).resolves.toBeUndefined()
    wrapper.unmount()
  })

  it('waits for a reload that is running', async () => {
    const responses = [deferred<LoadResult<Row>>(), deferred<LoadResult<Row>>()]
    let call = 0
    const { provider, wrapper } = gridWith(() => responses[call++].promise)
    responses[0].resolve({ items: [{ id: 1 }] })
    await flushPromises()

    const reloading = provider.refresh()
    await nextTick()
    let loaded = false
    const waiting = waitForGridLoaded(wrapper.element).then(() => { loaded = true })
    await flushPromises()
    expect(loaded).toBe(false)

    responses[1].resolve({ items: [{ id: 1 }, { id: 2 }] })
    await reloading
    await waiting

    expect(wrapper.findAll('tbody tr.grid-row')).toHaveLength(2)
    wrapper.unmount()
  })

  it('waits for the load a state change has just started', async () => {
    const responses = [deferred<LoadResult<Row>>(), deferred<LoadResult<Row>>()]
    let call = 0
    const { provider, wrapper } = gridWith(() => responses[call++].promise)
    responses[0].resolve({ items: [{ id: 1 }] })
    await waitForGridLoaded(wrapper.element)

    provider.getStateProvider().setFilter('status', 'open')
    let loaded = false
    const waiting = waitForGridLoaded(wrapper.element).then(() => { loaded = true })
    await flushPromises()
    expect(call).toBe(2)
    expect(loaded).toBe(false)

    responses[1].resolve({ items: [{ id: 1 }, { id: 2 }] })
    await waiting

    expect(wrapper.findAll('tbody tr.grid-row')).toHaveLength(2)
    wrapper.unmount()
  })

  it('finds Grids inside the root and waits for all of them', async () => {
    const slow = deferred<LoadResult<Row>>()
    const fast = new CallbackDataProvider<Row>({ loadFn: () => Promise.resolve({ items: [{ id: 1 }] }) })
    const late = new CallbackDataProvider<Row>({ loadFn: () => slow.promise })
    const Page = defineComponent({
      render: () => h('main', [
        h(Grid as never, { dataProvider: fast, columns }),
        h(Grid as never, { dataProvider: late, columns })
      ])
    })
    const wrapper = mount(Page, { attachTo: document.body })
    let loaded = false
    const waiting = waitForGridLoaded(wrapper.element).then(() => { loaded = true })

    await flushPromises()
    expect(loaded).toBe(false)

    slow.resolve({ items: [] })
    await waiting
    wrapper.unmount()
  })

  it('searches the document by default', async () => {
    const { wrapper } = gridWith(() => Promise.resolve({ items: [] }))

    await expect(waitForGridLoaded()).resolves.toBeUndefined()
    wrapper.unmount()
  })

  it('resolves for a Grid whose load failed, the error is on screen', async () => {
    const { wrapper } = gridWith(() => Promise.reject(new Error('down')))

    await expect(waitForGridLoaded(wrapper.element)).resolves.toBeUndefined()
    wrapper.unmount()
  })

  it('rejects when the Grid is still loading after the timeout', async () => {
    const { wrapper } = gridWith(() => new Promise<LoadResult<Row>>(() => {}))

    await expect(waitForGridLoaded(wrapper.element, { timeout: 20 }))
      .rejects.toThrow('waitForGridLoaded: a Grid is still loading after 20 ms')
    wrapper.unmount()
  })

  it('rejects when the root holds no Grid', async () => {
    const root = document.createElement('div')

    await expect(waitForGridLoaded(root, { timeout: 20 }))
      .rejects.toThrow('waitForGridLoaded: no Grid was found after 20 ms')
  })
})
