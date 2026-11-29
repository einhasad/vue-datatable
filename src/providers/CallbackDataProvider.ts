import { nextTick, ref, shallowRef, type Ref } from 'vue'
import type {
  DataProvider,
  DataProviderConfig,
  LoadOptions,
  LoadResult,
  RefreshOptions,
  PaginationInfo,
  SortState,
  KeysetPaginationState,
  KeysetPosition,
  OffsetPaginationState
} from '../types'
import type { StateProvider } from '../state/StateProvider'
import { InMemoryStateProvider } from '../state/InMemoryStateProvider'
import { activeFilters } from '../state/toQueryParams'
import { toError } from './loadError'

export type CallbackLoadFn<T, R = LoadResult<T>> = (
  options: LoadOptions,
  keysetPagination: KeysetPaginationState | null,
  offsetPagination: OffsetPaginationState | null
) => Promise<R>

export type CallbackResponseAdapter<T, R> = (response: R) => LoadResult<T>

export type CallbackDedupe = 'tick' | 'in-flight'

function isLoadResult<T>(value: unknown): value is LoadResult<T> {
  return typeof value === 'object' && value !== null && Array.isArray((value as { items?: unknown }).items)
}

export type CallbackSortFn = (sort: SortState) => void
export type CallbackKeysetPaginationFn = (state: KeysetPaginationState) => void
export type CallbackOffsetPaginationFn = (state: OffsetPaginationState) => void

export interface CallbackDataProviderConfig<T = unknown, R = LoadResult<T>> extends DataProviderConfig {
  /**
   * Required: loads data. Receives the current sort (`sortField`/`sortOrder`), the non-empty
   * filters of the state provider (`searchParams`), the base `params` and the current pagination states.
   * A returned `pagination` updates the offset pagination state and a returned `keyset`
   * the keyset pagination state (when enabled).
   */
  loadFn: CallbackLoadFn<T, R>
  /**
   * Maps what `loadFn` resolves to (a server envelope) to items and pagination.
   * Required when `loadFn` does not resolve to a `LoadResult`.
   */
  responseAdapter?: CallbackResponseAdapter<T, R>
  /** Optional: base params handed to `loadFn` as `options.params` on every load. Replace them with `setParams()`. */
  params?: Record<string, unknown>
  /**
   * Optional: share one `loadFn` call between identical loads (same sort, filters, params and pagination).
   * `'tick'` shares within the same tick, `'in-flight'` for as long as the first call is pending.
   * Off by default: every load calls `loadFn`.
   */
  dedupe?: CallbackDedupe
  /** Optional: custom sort handler. Sort state is always stored internally as well. */
  sortFn?: CallbackSortFn
  /**
   * Optional: enable keyset pagination.
   * If not provided → setKeysetPagination() / getKeysetPagination() throw.
   */
  keysetPaginationFn?: CallbackKeysetPaginationFn
  /**
   * Optional: enable offset pagination.
   * If not provided → setOffsetPagination() / getOffsetPagination() throw.
   */
  offsetPaginationFn?: CallbackOffsetPaginationFn
  /** Optional: holds filters and sort. Defaults to a new InMemoryStateProvider. */
  stateProvider?: StateProvider
}

/**
 * CallbackDataProvider — fully configurable via callbacks.
 *
 * Pagination is opt-in:
 * - No `keysetPaginationFn` in config → setKeysetPagination() / getKeysetPagination() throw
 * - No `offsetPaginationFn` in config → setOffsetPagination() / getOffsetPagination() throw
 *
 * Only the most recent load() updates items, pagination, the error and the loading flag;
 * responses of superseded requests are returned to their caller but otherwise ignored.
 */
export class CallbackDataProvider<T = unknown, R = LoadResult<T>> implements DataProvider<T> {
  private readonly config: CallbackDataProviderConfig<T, R>
  private readonly stateProvider: StateProvider
  private params: Record<string, unknown>
  private loading = ref(false)
  private items = ref<T[]>([])
  private readonly lastError = shallowRef<Error | null>(null)
  private sortState: SortState | null = null
  private readonly keysetState = shallowRef<KeysetPaginationState | null>(null)
  private offsetState: Ref<OffsetPaginationState | null> = ref(null)
  private latestRequestId = 0
  private sharedLoad: { key: string, requestId: number, result: Promise<LoadResult<T>> } | null = null
  private visibleLoad: Promise<LoadResult<T>> | null = null

  constructor(config: CallbackDataProviderConfig<T, R> & { responseAdapter: CallbackResponseAdapter<T, R> })
  constructor(config: CallbackDataProviderConfig<T, LoadResult<T>>)
  constructor(config: CallbackDataProviderConfig<T, R> | CallbackDataProviderConfig<T, LoadResult<T>>) {
    this.config = config as CallbackDataProviderConfig<T, R>
    this.stateProvider = config.stateProvider ?? new InMemoryStateProvider()
    this.params = { ...config.params }
  }

  load(options?: LoadOptions): Promise<LoadResult<T>> {
    const key = this.config.dedupe ? this.loadKey(options) : null
    if (key !== null && this.sharedLoad?.key === key && this.sharedLoad.requestId === this.latestRequestId) {
      return this.sharedLoad.result
    }
    const requestId = ++this.latestRequestId
    const result = this.request(requestId, options, false)
    this.visibleLoad = result
    if (key !== null) this.share({ key, requestId, result })
    return result
  }

  refresh(options?: RefreshOptions): Promise<LoadResult<T>> {
    if (!options?.silent) return this.load()
    if (this.loading.value && this.visibleLoad) return this.visibleLoad
    return this.request(++this.latestRequestId, undefined, true)
  }

  private loadKey(options?: LoadOptions): string | null {
    try {
      return JSON.stringify([options ?? this.currentLoadOptions(), this.keysetState.value, this.offsetState.value])
    } catch {
      return null
    }
  }

  private async request(requestId: number, options: LoadOptions | undefined, silent: boolean): Promise<LoadResult<T>> {
    if (!silent) this.loading.value = true
    try {
      const response = await this.config.loadFn(
        options ?? this.currentLoadOptions(),
        this.keysetState.value,
        this.offsetState.value
      )
      const result = this.loadResultOf(response)
      if (requestId === this.latestRequestId) {
        this.items.value = result.items
        this.applyReturnedPagination(result.pagination, result.items.length)
        this.applyReturnedKeyset(result.keyset, result.items.length)
        this.lastError.value = null
      }
      return result
    } catch (reason) {
      if (requestId === this.latestRequestId && !silent) this.lastError.value = toError(reason)
      throw reason
    } finally {
      if (requestId === this.latestRequestId) {
        this.loading.value = false
      }
    }
  }

  private loadResultOf(response: R): LoadResult<T> {
    const adapt = this.config.responseAdapter
    const result: unknown = adapt ? adapt(response) : response
    if (isLoadResult<T>(result)) return result
    throw new Error(adapt
      ? 'CallbackDataProvider: responseAdapter must return { items: [...] }.'
      : 'CallbackDataProvider: loadFn must resolve to { items: [...] }. Pass responseAdapter to map another response shape.')
  }

  private share(shared: NonNullable<typeof this.sharedLoad>): void {
    this.sharedLoad = shared
    const release = (): void => {
      if (this.sharedLoad === shared) this.sharedLoad = null
    }
    if (this.config.dedupe === 'tick') {
      void nextTick(release)
    } else {
      shared.result.then(release, release)
    }
  }

  /** Replaces the base params handed to `loadFn`. Does not reload: call `refresh()`. */
  setParams(params: Record<string, unknown>): void {
    this.params = { ...params }
  }

  getParams(): Record<string, unknown> {
    return { ...this.params }
  }

  isLoading(): boolean { return this.loading.value }
  getCurrentItems(): T[] { return this.items.value as T[] }
  getError(): Error | null { return this.lastError.value }

  setSort(sort: SortState): void {
    this.sortState = sort
    if (this.config.sortFn) { this.config.sortFn(sort) }
  }

  getSort(): SortState | null { return this.sortState ?? this.stateProvider.getSort() }
  getStateProvider(_key?: string): StateProvider { return this.stateProvider }

  // --- Keyset pagination (THROWS if not configured) ---
  setKeysetPagination(state: KeysetPaginationState): void {
    if (!this.config.keysetPaginationFn) {
      throw new Error(
        'CallbackDataProvider: keyset pagination is not configured. ' +
        'Provide `keysetPaginationFn` in config to enable it.'
      )
    }
    this.keysetState.value = state
    this.config.keysetPaginationFn(state)
  }

  getKeysetPagination(): KeysetPaginationState | null {
    if (!this.config.keysetPaginationFn) {
      throw new Error(
        'CallbackDataProvider: keyset pagination is not configured. ' +
        'Provide `keysetPaginationFn` in config to enable it.'
      )
    }
    return this.keysetState.value
  }

  // --- Offset pagination (THROWS if not configured) ---
  setOffsetPagination(state: OffsetPaginationState): void {
    if (!this.config.offsetPaginationFn) {
      throw new Error(
        'CallbackDataProvider: offset pagination is not configured. ' +
        'Provide `offsetPaginationFn` in config to enable it.'
      )
    }
    this.offsetState.value = state
    this.config.offsetPaginationFn(state)
  }

  getOffsetPagination(): OffsetPaginationState | null {
    if (!this.config.offsetPaginationFn) {
      throw new Error(
        'CallbackDataProvider: offset pagination is not configured. ' +
        'Provide `offsetPaginationFn` in config to enable it.'
      )
    }
    return this.offsetState.value
  }

  /**
   * Replace current items reactively without invoking the load callback.
   * Does not change sort, pagination, or loading state.
   */
  setRows(newRows: T[]): void {
    this.items.value = newRows
  }

  private currentLoadOptions(): LoadOptions {
    const sort = this.getSort()
    const options: LoadOptions = sort?.order
      ? { sortField: sort.field, sortOrder: sort.order }
      : { sortOrder: null }
    const searchParams = activeFilters(this.stateProvider)
    if (Object.keys(searchParams).length > 0) {
      options.searchParams = searchParams
    }
    if (Object.keys(this.params).length > 0) {
      options.params = { ...this.params }
    }
    return options
  }

  private applyReturnedKeyset(keyset: KeysetPosition | undefined, itemCount: number): void {
    if (!keyset || !this.config.keysetPaginationFn) return
    this.keysetState.value = {
      cursor: keyset.cursor,
      pageSize: this.keysetState.value?.pageSize ?? itemCount,
      hasNextPage: keyset.hasNextPage
    }
  }

  private applyReturnedPagination(pagination: Partial<PaginationInfo> | undefined, itemCount: number): void {
    if (!pagination || !this.config.offsetPaginationFn) return
    const current = this.offsetState.value
    const pageSize = pagination.pageSize ?? current?.pageSize ?? itemCount
    if (pageSize <= 0) return
    const next: OffsetPaginationState = {
      ...current,
      page: pagination.currentPage ?? current?.page ?? 1,
      pageSize,
    }
    if (pagination.totalItems !== undefined) {
      next.totalItems = pagination.totalItems
      delete next.totalPages
    }
    if (pagination.totalPages !== undefined) next.totalPages = pagination.totalPages
    this.offsetState.value = next
  }
}
