import { ref, computed, watch, onMounted, type ComputedRef, type Ref } from 'vue'
import type {
  DataProvider,
  LoadResult,
  SortState,
  SortOrder,
  PaginationInfo,
  OffsetPaginationState,
  KeysetPaginationState
} from '../types'
import type { StateProvider } from '../state/StateProvider'
import { firstFilterValue } from '../state/stateCore'
import { toError } from '../providers/loadError'

const PAGE_STATE_KEY = 'page'

interface UseGridStateOptions<T> {
  dataProvider: DataProvider<T>
  stateProvider: ComputedRef<StateProvider | undefined>
  autoLoad: boolean
  emit: {
    (e: 'loaded'): void
    (e: 'error', error: Error): void
  }
}

interface UseGridStateReturn<T> {
  items: ComputedRef<T[]>
  loading: ComputedRef<boolean>
  loadedOnce: Ref<boolean>
  error: ComputedRef<Error | null>
  retry: () => Promise<void>
  sortState: ComputedRef<SortState | null>
  paginationState: ComputedRef<PaginationInfo | null>
  keysetState: ComputedRef<KeysetPaginationState | null>
  hasMore: ComputedRef<boolean>
  loadMore: () => Promise<void>
  handleSort: (field: string, order: SortOrder) => void
  handleSetPage: (page: number) => Promise<void>
  refresh: () => Promise<LoadResult<T>>
}

interface StateSnapshot {
  filtersKey: string
  sort: SortState | null
  page: number | null
}

type GridLoadStage = 'none' | 'requested' | 'openingLastPage'

function toPaginationInfo(offset: OffsetPaginationState): PaginationInfo {
  return {
    currentPage: offset.page,
    totalPages: offset.totalPages ?? Math.ceil((offset.totalItems ?? 0) / offset.pageSize),
    totalItems: offset.totalItems ?? 0,
    pageSize: offset.pageSize,
  }
}

function sortKey(sort: SortState | null | undefined): string {
  return sort?.order ? `${sort.field}:${sort.order}` : ''
}

function toPageNumber(stored: string): number | null {
  return /^[1-9]\d*$/.test(stored) ? Number(stored) : null
}

function safeGetOffsetPagination<T>(dp: DataProvider<T>): OffsetPaginationState | null {
  try { return dp.getOffsetPagination() } catch { return null }
}

function safeGetKeysetPagination<T>(dp: DataProvider<T>): KeysetPaginationState | null {
  try { return dp.getKeysetPagination() } catch { return null }
}

export function useGridState<T>(options: UseGridStateOptions<T>): UseGridStateReturn<T> {
  const { dataProvider, stateProvider, emit } = options

  const items = computed(() => dataProvider.getCurrentItems())

  const gridLoadStage = ref<GridLoadStage>('none')
  const loading = computed(() => dataProvider.isLoading() || gridLoadContinues())

  function gridLoadContinues(): boolean {
    if (gridLoadStage.value === 'openingLastPage') return true
    return gridLoadStage.value === 'requested' && overshotLastPage() !== null
  }

  function overshotLastPage(): number | null {
    const offset = safeGetOffsetPagination(dataProvider)
    if (!offset) return null
    const { totalPages } = toPaginationInfo(offset)
    return totalPages > 0 && offset.page > totalPages ? totalPages : null
  }

  const loadedOnce = ref(!options.autoLoad && !dataProvider.isLoading())
  const gridLoadError = ref<Error | null>(null)
  let latestGridLoad = 0
  watch(loading, (isLoading, wasLoading) => {
    if (wasLoading && !isLoading) {
      loadedOnce.value = true
      gridLoadError.value = null
    }
  }, { flush: 'sync' })

  const error = computed<Error | null>(() => (dataProvider.getError ? dataProvider.getError() : gridLoadError.value))

  const sortVersion = ref(0)
  const sortState = computed<SortState | null>(() => {
    void sortVersion.value
    const sort = dataProvider.getSort()
    return sort ? { ...sort } : null
  })

  const restoredSort = stateProvider.value?.getSort()
  if (restoredSort && sortKey(restoredSort) !== sortKey(dataProvider.getSort())) {
    dataProvider.setSort({ ...restoredSort })
  }
  let appliedSortKey = sortKey(stateProvider.value?.getSort())

  function statePage(): number | null {
    return toPageNumber(firstFilterValue(stateProvider.value?.getValue(PAGE_STATE_KEY)))
  }

  function applyStatePage(page: number | null): boolean {
    const current = safeGetOffsetPagination(dataProvider)
    const target = page ?? 1
    if (!current || current.page === target) return false
    dataProvider.setOffsetPagination({ ...current, page: target })
    return true
  }

  let appliedStatePage = statePage()
  if (appliedStatePage !== null) applyStatePage(appliedStatePage)

  const rawPagination = computed<OffsetPaginationState | null>(() => safeGetOffsetPagination(dataProvider))

  const keysetVersion = ref(0)
  const keysetState = computed<KeysetPaginationState | null>(() => {
    void keysetVersion.value
    void dataProvider.isLoading()
    const keyset = safeGetKeysetPagination(dataProvider)
    return keyset ? { ...keyset } : null
  })

  const paginationState = computed<PaginationInfo | null>(() => {
    const offset = rawPagination.value
    if (offset) return toPaginationInfo(offset)
    const keyset = keysetState.value
    return keyset ? { currentPage: 1, totalPages: 0, totalItems: 0, pageSize: keyset.pageSize } : null
  })

  const hasMore = computed<boolean>(() => {
    if (keysetState.value) return keysetState.value.hasNextPage
    const pagination = paginationState.value
    return pagination !== null && pagination.currentPage < pagination.totalPages
  })

  async function refresh(): Promise<LoadResult<T>> {
    const gridLoad = ++latestGridLoad
    gridLoadStage.value = 'requested'
    try {
      const result = await loadExistingPage(gridLoad)
      if (gridLoad === latestGridLoad) gridLoadError.value = null
      sortVersion.value++
      emit('loaded')
      return result
    } catch (reason) {
      if (gridLoad === latestGridLoad) gridLoadError.value = toError(reason)
      emit('error', reason as Error)
      throw reason
    } finally {
      keysetVersion.value++
      if (!dataProvider.isLoading()) loadedOnce.value = true
    }
  }

  async function loadExistingPage(gridLoad: number): Promise<LoadResult<T>> {
    try {
      const result = await dataProvider.refresh()
      const lastPage = gridLoad === latestGridLoad ? overshotLastPage() : null
      if (lastPage === null) return result
      gridLoadStage.value = 'openingLastPage'
      openPage(lastPage)
      return await dataProvider.refresh()
    } finally {
      if (gridLoad === latestGridLoad) gridLoadStage.value = 'none'
    }
  }

  function retry(): Promise<void> {
    if (dataProvider.retry) return reportProviderStep(repeatFailedLoad)
    return refresh().then(() => {}, () => {})
  }

  async function repeatFailedLoad(): Promise<void> {
    try {
      await dataProvider.retry!()
      gridLoadError.value = null
    } catch (reason) {
      gridLoadError.value = toError(reason)
      throw reason
    }
  }

  function handleSort(field: string, order: SortOrder): void {
    dataProvider.setSort({ field, order })
    if (order) {
      stateProvider.value?.setSort(field, order)
    } else {
      stateProvider.value?.clearSort()
    }
    appliedSortKey = sortKey({ field, order })
    sortVersion.value++
    resetToFirstPage()
    refresh().catch(() => {})
  }

  function resetKeysetCursor(): void {
    const keyset = safeGetKeysetPagination(dataProvider)
    if (keyset && keyset.cursor !== null) {
      dataProvider.setKeysetPagination({ ...keyset, cursor: null })
      keysetVersion.value++
    }
  }

  function resetToFirstPage(): void {
    resetKeysetCursor()
    const current = safeGetOffsetPagination(dataProvider)
    if (current && current.page !== 1) {
      dataProvider.setOffsetPagination({ ...current, page: 1 })
      stateProvider.value?.setValue(PAGE_STATE_KEY, '1')
      appliedStatePage = statePage()
    }
  }

  function applyStateSort(sort: SortState | null): void {
    appliedSortKey = sortKey(sort)
    if (appliedSortKey !== sortKey(dataProvider.getSort())) {
      dataProvider.setSort(sort ? { ...sort } : { field: dataProvider.getSort()?.field ?? '', order: null })
    }
    sortVersion.value++
  }

  function openPage(page: number): void {
    const current = safeGetOffsetPagination(dataProvider)
    if (current) {
      dataProvider.setOffsetPagination({ ...current, page })
    }
    stateProvider.value?.setValue(PAGE_STATE_KEY, String(page))
    appliedStatePage = statePage()
  }

  async function handleSetPage(page: number): Promise<void> {
    openPage(page)
    await refresh()
  }

  async function reportProviderStep(step: () => Promise<void>): Promise<void> {
    const rowsBefore = dataProvider.getCurrentItems()
    const countBefore = rowsBefore.length
    try {
      await step()
      const rows = dataProvider.getCurrentItems()
      if (rows !== rowsBefore || rows.length !== countBefore) emit('loaded')
    } catch (reason) {
      emit('error', reason as Error)
    } finally {
      keysetVersion.value++
    }
  }

  function loadMore(): Promise<void> {
    if (dataProvider.isLoading() || !hasMore.value) return Promise.resolve()
    if (dataProvider.loadMore) return reportProviderStep(() => dataProvider.loadMore!())
    const offset = keysetState.value ? null : safeGetOffsetPagination(dataProvider)
    const nextPage = offset ? handleSetPage(offset.page + 1) : refresh()
    return nextPage.then(() => {}, () => {})
  }

  function stateSnapshot(): StateSnapshot | undefined {
    const state = stateProvider.value?.state
    if (!state) return undefined
    const { [PAGE_STATE_KEY]: _, ...filters } = state.filters
    return { filtersKey: JSON.stringify(filters), sort: state.sort, page: statePage() }
  }

  let appliedFiltersKey = stateSnapshot()?.filtersKey
  let initialLoadStarted = !options.autoLoad

  function followState(current: StateSnapshot | undefined): void {
    const filtersChanged = current?.filtersKey !== appliedFiltersKey
    const sortChanged = sortKey(current?.sort) !== appliedSortKey
    const statePageChanged = current !== undefined && current.page !== appliedStatePage
    appliedFiltersKey = current?.filtersKey
    if (sortChanged) applyStateSort(current?.sort ?? null)
    if (statePageChanged) appliedStatePage = current.page
    if (!initialLoadStarted) {
      if (statePageChanged) applyStatePage(current.page)
      return
    }
    if (statePageChanged) {
      if (filtersChanged || sortChanged) resetKeysetCursor()
      if (applyStatePage(current.page) || filtersChanged || sortChanged) refresh().catch(() => {})
    } else if (filtersChanged || sortChanged) {
      resetToFirstPage()
      refresh().catch(() => {})
    }
  }

  onMounted(() => {
    if (!options.autoLoad) return
    followState(stateSnapshot())
    initialLoadStarted = true
    refresh().catch(() => {})
  })

  watch(stateSnapshot, current => followState(current))

  return { items, loading, loadedOnce, error, retry, sortState, paginationState, keysetState, hasMore, loadMore, handleSort, handleSetPage, refresh }
}
