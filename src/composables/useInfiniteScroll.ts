import { computed, ref, shallowRef, type ComputedRef } from 'vue'
import type { DataProvider, KeysetPosition, LoadOptions, LoadResult, RefreshOptions } from '../types'
import type { ScrollPaginationInfo } from '../ScrollPagination.vue'
import { toError } from '../providers/loadError'

export interface UseInfiniteScrollOptions<T = unknown> {
  /**
   * How the source provider pages. `'offset'`: page numbers through `setOffsetPagination()`.
   * `'keyset'`: a cursor through `setKeysetPagination()`; every load returns one page and the next cursor.
   */
  mode: 'offset' | 'keyset'
  /** Rows per request. */
  pageSize: number
  /**
   * Most rows kept in `items` (and so in the DOM). When more are loaded the oldest leave from the top
   * and `loadEarlier()` brings them back. Raised to `pageSize` when smaller. Default: no limit.
   */
  bufferSize?: number
  /**
   * What `dataProvider.refresh({ silent: true })` reads again. `'first-page'` (default): page 1 replaces the list.
   * `'loaded-pages'`: every loaded page is fetched again (in parallel in offset mode, one after another in
   * keyset mode) and replaces the list at once; a failure keeps the rows and sets `error`.
   */
  silentRefresh?: 'first-page' | 'loaded-pages'
  /**
   * Identity of a row. When set, a loaded page leaves out the rows whose key is already in the list and
   * `dropped` counts them; a page that brings only such rows is followed by the next one.
   */
  rowKey?: (row: T) => PropertyKey
}

export interface UseInfiniteScrollReturn<T> {
  /** Pass this to `<Grid :data-provider>`: it serves the accumulated rows and starts over on `refresh()`. */
  dataProvider: DataProvider<T>
  /** The accumulated rows, at most `bufferSize` of them. */
  items: ComputedRef<T[]>
  hasMore: ComputedRef<boolean>
  hasEarlier: ComputedRef<boolean>
  /** Appends the next page. Does nothing while a load runs, when there is no more, or after a failure until `retry()`. Never rejects. */
  loadMore: () => Promise<void>
  /** Brings back rows that `bufferSize` dropped from the top. Never rejects. */
  loadEarlier: () => Promise<void>
  /** Starts over with the first page. Never rejects. */
  reload: () => Promise<void>
  /** Repeats the load that failed last. Never rejects. */
  retry: () => Promise<void>
  /** The first page is loading (mount, sort, filter, `reload()`). */
  loading: ComputedRef<boolean>
  /** A next page is loading. */
  loadingMore: ComputedRef<boolean>
  /** Failure of the last load, `null` after one that succeeded. */
  error: ComputedRef<Error | null>
  /** Loaded rows above `items` that `bufferSize` has dropped. */
  skipped: ComputedRef<number>
  /** Rows that `rowKey` left out as already loaded since the list started over. Always 0 without `rowKey`. */
  dropped: ComputedRef<number>
  /** `hasMore` / `hasEarlier` in the shape `<ScrollPagination :pagination>` takes. */
  pagination: ScrollPaginationInfo
}

type FailedStep = 'reload' | 'more' | 'refresh'

const FIRST_PAGE: KeysetPosition = { cursor: null, hasNextPage: false }

function settled(promise: Promise<unknown>): Promise<void> {
  return promise.then(() => {}, () => {})
}

export function useInfiniteScroll<T>(
  provider: DataProvider<T>,
  options: UseInfiniteScrollOptions<T>
): UseInfiniteScrollReturn<T> {
  const { mode, pageSize, rowKey } = options
  const bufferSize = Math.max(options.bufferSize ?? Infinity, pageSize)
  const refreshesLoadedPages = options.silentRefresh === 'loaded-pages'

  const rows = shallowRef<T[]>([])
  const windowStart = ref(0)
  const windowEnd = ref(0)
  const moreOnServer = ref(false)
  const loadingFirst = ref(false)
  const loadingNext = ref(false)
  const lastError = shallowRef<Error | null>(null)
  const droppedRows = ref(0)

  let generation = 0
  let loadedPages = 0
  let nextPosition = FIRST_PAGE
  let failedStep: FailedStep | null = null
  let runningReload: Promise<LoadResult<T>> | null = null

  const items = computed(() => rows.value.slice(windowStart.value, windowEnd.value))
  const hasMore = computed(() => windowEnd.value < rows.value.length || moreOnServer.value)
  const hasEarlier = computed(() => windowStart.value > 0)

  function showLatest(count: number): void {
    windowEnd.value = Math.min(windowEnd.value + count, rows.value.length)
    windowStart.value = Math.max(0, windowEnd.value - bufferSize)
  }

  function keysOf(loaded: T[]): Set<PropertyKey> {
    return rowKey ? new Set(loaded.map(rowKey)) : new Set()
  }

  function unseen(known: Set<PropertyKey>, incoming: T[]): T[] {
    if (!rowKey) return incoming
    return incoming.filter((row) => {
      const key = rowKey(row)
      if (known.has(key)) return false
      known.add(key)
      return true
    })
  }

  function aimAt(page: number, position: KeysetPosition): void {
    if (mode === 'keyset') {
      provider.setKeysetPagination({ cursor: position.cursor, pageSize, hasNextPage: position.hasNextPage })
      return
    }
    provider.setOffsetPagination({ ...provider.getOffsetPagination(), page, pageSize })
  }

  function positionAfter(page: number, result: LoadResult<T>): KeysetPosition {
    if (mode === 'keyset') {
      const position = result.keyset ?? provider.getKeysetPagination()
      return { cursor: position?.cursor ?? null, hasNextPage: position?.hasNextPage === true }
    }
    const offset = provider.getOffsetPagination()
    const totalPages = offset?.totalPages
      ?? (offset?.totalItems === undefined ? undefined : Math.ceil(offset.totalItems / pageSize))
    return { cursor: null, hasNextPage: totalPages === undefined ? result.items.length >= pageSize : page < totalPages }
  }

  function accept(page: number, result: LoadResult<T>, loaded: T[]): void {
    rows.value = loaded
    loadedPages = page
    nextPosition = positionAfter(page, result)
    moreOnServer.value = nextPosition.hasNextPage
    failedStep = null
    lastError.value = null
  }

  function fail(step: FailedStep, reason: unknown): void {
    failedStep = step
    lastError.value = toError(reason)
  }

  async function startOver(load: () => Promise<LoadResult<T>>, silent: boolean): Promise<LoadResult<T>> {
    const mine = ++generation
    loadingNext.value = false
    if (!silent) loadingFirst.value = true
    try {
      aimAt(1, FIRST_PAGE)
      const result = await load()
      if (mine === generation) {
        const firstRows = unseen(new Set(), result.items)
        droppedRows.value = result.items.length - firstRows.length
        accept(1, result, firstRows)
        windowStart.value = 0
        windowEnd.value = Math.min(firstRows.length, bufferSize)
      }
      return result
    } catch (reason) {
      if (mine === generation && !silent) fail('reload', reason)
      throw reason
    } finally {
      if (mine === generation) loadingFirst.value = false
    }
  }

  function loadFirstPage(loadOptions?: LoadOptions): Promise<LoadResult<T>> {
    const reloading = startOver(() => provider.load(loadOptions), false)
    runningReload = reloading
    return reloading
  }

  function refetchOffsetPages(count: number): Promise<LoadResult<T>[]> {
    return Promise.all(Array.from({ length: count }, (_, index) => {
      aimAt(index + 1, FIRST_PAGE)
      return provider.refresh({ silent: true })
    }))
  }

  async function refetchKeysetPages(count: number, isCurrent: () => boolean): Promise<LoadResult<T>[]> {
    const results: LoadResult<T>[] = []
    let position = FIRST_PAGE
    for (let page = 1; page <= count && isCurrent(); page++) {
      aimAt(page, position)
      const result = await provider.refresh({ silent: true })
      results.push(result)
      position = positionAfter(page, result)
      if (!position.hasNextPage) break
    }
    return results
  }

  async function refreshLoadedPages(): Promise<LoadResult<T>> {
    const mine = ++generation
    const isCurrent = (): boolean => mine === generation
    try {
      const results = mode === 'offset'
        ? await refetchOffsetPages(loadedPages)
        : await refetchKeysetPages(loadedPages, isCurrent)
      if (!isCurrent()) return { items: items.value }
      const fetched = results.flatMap(result => result.items)
      const refreshed = unseen(new Set(), fetched)
      const shown = windowEnd.value - windowStart.value
      droppedRows.value = fetched.length - refreshed.length
      accept(results.length, results[results.length - 1], refreshed)
      windowEnd.value = Math.min(refreshed.length, windowStart.value + shown)
      windowStart.value = Math.max(0, Math.min(windowStart.value, windowEnd.value - shown))
      return { items: items.value }
    } catch (reason) {
      if (isCurrent()) fail('refresh', reason)
      throw reason
    }
  }

  function refresh(refreshOptions?: RefreshOptions): Promise<LoadResult<T>> {
    if (!refreshOptions?.silent) return loadFirstPage()
    if (loadingFirst.value && runningReload) return runningReload
    if (loadingNext.value) return Promise.resolve({ items: items.value })
    if (refreshesLoadedPages && loadedPages > 0) return refreshLoadedPages()
    return startOver(() => provider.refresh({ silent: true }), true)
  }

  async function fetchNextPage(): Promise<void> {
    const mine = ++generation
    loadingNext.value = true
    try {
      let onlyKnownRows = false
      do {
        const page = loadedPages + 1
        aimAt(page, nextPosition)
        const result = await provider.load()
        if (mine !== generation) return
        const fresh = unseen(keysOf(rows.value), result.items)
        droppedRows.value += result.items.length - fresh.length
        accept(page, result, [...rows.value, ...fresh])
        onlyKnownRows = result.items.length > 0 && fresh.length === 0
      } while (onlyKnownRows && moreOnServer.value)
      showLatest(pageSize)
    } catch (reason) {
      if (mine !== generation) return
      fail('more', reason)
      throw reason
    } finally {
      if (mine === generation) loadingNext.value = false
    }
  }

  function nextPage(): Promise<void> {
    if (loadingFirst.value || loadingNext.value || !hasMore.value) return Promise.resolve()
    if (windowEnd.value < rows.value.length) {
      showLatest(pageSize)
      return Promise.resolve()
    }
    return fetchNextPage()
  }

  function providerLoadMore(): Promise<void> {
    return failedStep === null ? nextPage() : Promise.resolve()
  }

  function loadEarlier(): Promise<void> {
    if (loadingFirst.value || loadingNext.value || !hasEarlier.value) return Promise.resolve()
    windowStart.value = Math.max(0, windowStart.value - pageSize)
    windowEnd.value = Math.min(windowStart.value + bufferSize, rows.value.length)
    return Promise.resolve()
  }

  function repeatFailedStep(): Promise<void> {
    if (failedStep === 'reload') return loadFirstPage().then(() => {})
    if (failedStep === 'more') return nextPage()
    if (failedStep === 'refresh') return refreshLoadedPages().then(() => {})
    return Promise.resolve()
  }

  function setRows(newRows: T[]): void {
    rows.value = [...rows.value.slice(0, windowStart.value), ...newRows, ...rows.value.slice(windowEnd.value)]
    windowEnd.value = windowStart.value + newRows.length
  }

  function refusePaging(): never {
    throw new Error('useInfiniteScroll: the position in the list is changed with loadMore(), loadEarlier() and reload()')
  }

  const dataProvider: DataProvider<T> = {
    load: loadFirstPage,
    refresh,
    loadMore: providerLoadMore,
    retry: repeatFailedStep,
    isLoading: () => loadingFirst.value,
    getCurrentItems: () => items.value,
    getError: () => lastError.value,
    setSort: sort => provider.setSort(sort),
    getSort: () => provider.getSort(),
    getStateProvider: key => provider.getStateProvider(key),
    setKeysetPagination: refusePaging,
    getKeysetPagination: () => ({ cursor: null, pageSize, hasNextPage: hasMore.value }),
    setOffsetPagination: refusePaging,
    getOffsetPagination: () => null,
    setRows,
  }

  return {
    dataProvider,
    items,
    hasMore,
    hasEarlier,
    loadMore: () => settled(providerLoadMore()),
    loadEarlier,
    reload: () => settled(loadFirstPage()),
    retry: () => settled(repeatFailedStep()),
    loading: computed(() => loadingFirst.value),
    loadingMore: computed(() => loadingNext.value),
    error: computed(() => lastError.value),
    skipped: computed(() => windowStart.value),
    dropped: computed(() => droppedRows.value),
    pagination: {
      hasMore: () => hasMore.value,
      hasEarlier: () => hasEarlier.value,
    },
  }
}
