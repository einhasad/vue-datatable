import { nextTick, ref, shallowRef, type Ref } from 'vue'
import type {
  DataProvider,
  LoadOptions,
  LoadResult,
  RefreshOptions,
  SortState,
  RouterLike,
  KeysetPaginationState,
  OffsetPaginationState
} from '../types'
import type { FilterValue, StateProvider } from '../state/StateProvider'
import { QueryParamsStateProvider } from '../state/QueryParamsStateProvider'
import { InMemoryStateProvider } from '../state/InMemoryStateProvider'
import { activeFilters } from '../state/toQueryParams'
import { toError } from './loadError'

/**
 * HTTP client function type for Elasticsearch requests
 */
export type ElasticHttpClient = (url: string, body: unknown) => Promise<unknown>

/**
 * Elasticsearch DSL query structure
 */
export interface ElasticQuery {
  query?: unknown
  post_filter?: unknown
  sort?: unknown[]
  aggs?: Record<string, unknown>
  from?: number
  size?: number
  _source?: string[] | boolean
  track_total_hits?: boolean
  search_after?: unknown[]
}

/**
 * Elasticsearch response structure
 */
export interface ElasticResponse<T = unknown> {
  hits: {
    total: {
      value: number
      relation: string
    }
    hits: Array<{
      _id: string
      _source: T
      sort?: unknown[]
    }>
  }
  aggregations?: Record<string, unknown>
}

/**
 * Adapter for transforming raw HTTP responses into ElasticResponse
 */
export interface ElasticResponseAdapter {
  adapt<T>(raw: unknown): ElasticResponse<T>
}

export type ElasticResponseAdapterFn<T = unknown> = (raw: unknown) => ElasticResponse<T>

/**
 * Default adapter - assumes response IS the ES response directly
 */
export class DefaultElasticResponseAdapter implements ElasticResponseAdapter {
  adapt<T>(raw: unknown): ElasticResponse<T> {
    return raw as ElasticResponse<T>
  }
}

/**
 * Builds the query clause of one state-provider filter. Receives the filter's value
 * (never empty); return `null` or `undefined` to add no clause.
 */
export type ElasticClauseFn = (value: FilterValue) => unknown

/**
 * Position of a `composite` aggregation that pages with a cursor.
 */
export interface ElasticCompositePagination {
  /** Cursor of the requested page (`composite.after`), `null` on the first page. */
  after: Record<string, unknown> | null
  /** Cursor of the next page (`after_key` of the last response), `null` when that response was the last page. */
  next: Record<string, unknown> | null
  hasNextPage: boolean
  hasPreviousPage: boolean
}

interface CompositeResult {
  buckets?: unknown[]
  after_key?: Record<string, unknown>
}

interface RequestedState {
  filtersAndSort: string
  cursors: string
}

interface BuiltRequest {
  query: ElasticQuery
  aggregationsInPostFilter: ReadonlySet<string>
}

const ELASTIC_COMPOSITE_SIZE = 10

const wrappedByProvider = new WeakMap<object, ReadonlySet<string>>()

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null
}

function isFilterBucketAround(result: Record<string, unknown>, name: string): boolean {
  const inner = result[name]
  return typeof result.doc_count === 'number' && isObject(inner) && !Array.isArray(inner)
}

function compositeCursorKey(aggregation: string): string {
  return `after-${aggregation}`
}

function serialized(value: unknown): string | null {
  try {
    return JSON.stringify(value)
  } catch {
    return null
  }
}

/**
 * Constructor parameters for ElasticsearchDataProvider
 */
export interface ElasticsearchDataProviderConfig<T = unknown> {
  url: string
  index?: string
  pageSize?: number
  httpClient?: ElasticHttpClient
  /** Unwraps the Elasticsearch response from what `httpClient` resolves to: a function, or an object with `adapt()`. */
  responseAdapter?: ElasticResponseAdapter | ElasticResponseAdapterFn<T>
  stateProvider?: StateProvider
  router?: RouterLike
  defaultQuery?: unknown
  defaultSort?: unknown[]
  aggregations?: Record<string, unknown>
  sourceFields?: string[]
  trackTotalHits?: boolean
  /** Clause builders keyed by filter name: a filter with a value in the state provider becomes a query clause. */
  clauses?: Record<string, ElasticClauseFn>
  /** Clauses added to every request, before the filter clauses. */
  alwaysFilters?: unknown[]
  /**
   * Where `alwaysFilters` and the filter clauses go. `'post_filter'` (default) filters the hits after
   * aggregations ran; `'query'` puts them in `bool.filter` of the query, so they filter aggregations too.
   */
  filtersIn?: 'post_filter' | 'query'
  /** Called at the start of every load, before the request is built, for example to rebuild aggregations. */
  beforeLoad?: (provider: ElasticSearchDataProvider<T>) => void
  /**
   * Builds the rows from a response. Default: the `_source` of every hit. Use it when the rows are
   * aggregation buckets.
   */
  rows?: (response: ElasticResponse) => T[]
  /**
   * Names of `composite` aggregations that page with a cursor. The cursor of each is kept in the state
   * provider under `after-<name>` and is dropped when a filter or the sort changes.
   */
  compositeCursors?: string[]
}

/**
 * Project-agnostic Elasticsearch DataProvider.
 *
 * Only the most recent load() updates items, total, aggregations, the error and the loading flag;
 * responses of superseded requests are returned to their caller but otherwise ignored.
 */
export class ElasticSearchDataProvider<T = unknown> implements DataProvider<T> {
  public readonly pageSize: number
  private readonly url: string
  private readonly esIndex?: string
  private readonly httpClient: ElasticHttpClient
  private readonly adaptResponse: ElasticResponseAdapterFn<T>
  private readonly stateProvider: StateProvider
  private readonly defaultSortValue?: unknown[]
  private readonly sourceFieldsValue?: string[] | boolean
  private readonly trackTotalHitsValue: boolean
  private readonly clauses: Map<string, ElasticClauseFn>
  private readonly alwaysFilters: unknown[]
  private readonly filtersIn: 'post_filter' | 'query'
  private readonly beforeLoad?: (provider: ElasticSearchDataProvider<T>) => void
  private readonly compositeCursors: string[]
  private readonly rowsOf: (response: ElasticResponse<T>) => T[]

  private loading: Ref<boolean>
  private items: Ref<T[]>
  private currentQuery: unknown
  private currentPostFilter: unknown = null
  private aggregationsConfig: Record<string, unknown> | undefined
  private from = 0
  private readonly totalHits = ref(0)
  private latestRequestId = 0
  private readonly lastError = shallowRef<Error | null>(null)
  private visibleLoad: Promise<LoadResult<T>> | null = null
  private readonly lastAggregations = shallowRef<Record<string, unknown> | undefined>(undefined)
  private requestedState: RequestedState | null = null
  private pageLoaded = false
  private sentThisTick: { body: string, response: Promise<unknown> } | null = null
  private keysetPaginationState: KeysetPaginationState | null = null
  // Reactive so consumers (e.g. useGridState) observe pagination updates.
  private offsetPaginationState: Ref<OffsetPaginationState | null> = ref(null)
  private searchAfter: unknown[] | null = null

  constructor(config: ElasticsearchDataProviderConfig<T>) {
    this.clauses = new Map(Object.entries(config.clauses ?? {}))
    this.alwaysFilters = config.alwaysFilters ?? []
    this.filtersIn = config.filtersIn ?? 'post_filter'
    this.beforeLoad = config.beforeLoad
    this.compositeCursors = config.compositeCursors ?? []
    this.rowsOf = config.rows ?? (response => response.hits.hits.map(hit => hit._source))
    this.url = config.url
    this.esIndex = config.index
    this.pageSize = config.pageSize ?? 20
    this.trackTotalHitsValue = config.trackTotalHits ?? true
    this.sourceFieldsValue = config.sourceFields
    this.defaultSortValue = config.defaultSort
    this.aggregationsConfig = config.aggregations

    // StateProvider resolution
    if (config.stateProvider) {
      this.stateProvider = config.stateProvider
    } else if (config.router) {
      this.stateProvider = new QueryParamsStateProvider({
        router: config.router,
        prefix: 'search'
      })
    } else {
      this.stateProvider = new InMemoryStateProvider()
    }

    this.loading = ref(false)
    this.items = shallowRef<T[]>([])

    this.httpClient = config.httpClient ?? this.defaultHttpClient.bind(this)
    const adapter = config.responseAdapter ?? new DefaultElasticResponseAdapter()
    this.adaptResponse = typeof adapter === 'function' ? adapter : raw => adapter.adapt<T>(raw)

    this.currentQuery = config.defaultQuery ?? null

    // Auto-initialize offset pagination so the grid can render pagination controls
    this.offsetPaginationState.value = { page: 1, pageSize: this.pageSize }

    if (config.defaultSort && config.defaultSort.length > 0 && !this.stateProvider.getSort()) {
      const firstSort = config.defaultSort[0] as Record<string, unknown>
      const field = Object.keys(firstSort)[0]
      const order = firstSort[field] as 'asc' | 'desc'
      this.stateProvider.setSort(field, order)
    }
  }

  private async defaultHttpClient(url: string, body: unknown): Promise<unknown> {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    })

    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`)
    }

    return response.json()
  }

  private filterClauses(): unknown[] {
    const clauses = [...this.alwaysFilters]
    for (const [name, buildClause] of this.clauses) {
      const value = this.stateProvider.getFilter(name)
      if (value === null || value.length === 0) continue
      const clause = buildClause(value)
      if (clause != null) clauses.push(clause)
    }
    return clauses
  }

  private requestQuery(clauses: unknown[]): unknown {
    if (this.filtersIn !== 'query' || clauses.length === 0) return this.currentQuery ?? { match_all: {} }
    return this.currentQuery
      ? { bool: { must: [this.currentQuery], filter: clauses } }
      : { bool: { filter: clauses } }
  }

  private requestPostFilter(clauses: unknown[]): unknown {
    if (this.filtersIn !== 'post_filter' || clauses.length === 0) return this.currentPostFilter
    return { bool: { must: this.currentPostFilter ? [this.currentPostFilter, ...clauses] : clauses } }
  }

  private compositeAfter(aggregation: string): Record<string, unknown> | null {
    const stored = this.stateProvider.getValue(compositeCursorKey(aggregation))
    if (typeof stored !== 'string') return null
    try {
      const after: unknown = JSON.parse(stored)
      return typeof after === 'object' && after !== null && !Array.isArray(after)
        ? after as Record<string, unknown>
        : null
    } catch {
      return null
    }
  }

  private requestAggregations(): Record<string, unknown> | undefined {
    if (!this.aggregationsConfig || this.compositeCursors.length === 0) return this.aggregationsConfig
    const aggregations = { ...this.aggregationsConfig }
    for (const name of this.compositeCursors) {
      const aggregation = aggregations[name] as { composite?: Record<string, unknown> } | undefined
      if (!aggregation?.composite) continue
      const { after: _, ...composite } = aggregation.composite
      const after = this.compositeAfter(name)
      aggregations[name] = { ...aggregation, composite: after ? { ...composite, after } : composite }
    }
    return aggregations
  }

  private stateSnapshot(): RequestedState {
    const cursorKeys = this.compositeCursors.map(compositeCursorKey)
    const filters = Object.entries(activeFilters(this.stateProvider, cursorKeys))
      .sort(([first], [second]) => (first < second ? -1 : 1))
    return {
      filtersAndSort: JSON.stringify([filters, this.stateProvider.getSort()]),
      cursors: JSON.stringify(cursorKeys.map(key => this.stateProvider.getValue(key)))
    }
  }

  private dropStaleCompositeCursors(): void {
    if (this.compositeCursors.length === 0) return
    const current = this.stateSnapshot()
    const previous = this.requestedState
    const stale = this.pageLoaded
      && previous !== null
      && current.filtersAndSort !== previous.filtersAndSort
      && current.cursors === previous.cursors
    if (stale) this.compositeCursors.forEach(name => this.dropCompositeCursor(name))
    this.requestedState = stale ? this.stateSnapshot() : current
  }

  private dropCompositeCursor(aggregation: string): void {
    const key = compositeCursorKey(aggregation)
    if (this.stateProvider.getValue(key) !== null) this.stateProvider.deleteValue(key)
  }

  private pagedAggregation(aggregation?: string): string | null {
    const name = aggregation ?? this.compositeCursors[0]
    return this.compositeCursors.includes(name) ? name : null
  }

  private sendOncePerTick(requestData: unknown): Promise<unknown> {
    const body = this.compositeCursors.length > 0 ? serialized(requestData) : null
    if (body === null) return this.httpClient(this.url, requestData)
    if (this.sentThisTick?.body === body) return this.sentThisTick.response
    const sent = { body, response: this.httpClient(this.url, requestData) }
    this.sentThisTick = sent
    void nextTick(() => {
      if (this.sentThisTick === sent) this.sentThisTick = null
    })
    return sent.response
  }

  private buildRequest(options: LoadOptions = { sortOrder: null }): BuiltRequest {
    const clauses = this.filterClauses()
    const postFilter = this.requestPostFilter(clauses)
    const aggregations = this.requestAggregations()
    const aggregationsInPostFilter = new Set<string>()
    const query: ElasticQuery = {
      query: this.requestQuery(clauses),
      size: this.pageSize,
      from: this.from
    }

    // Keyset pagination overrides offset when active
    if (this.searchAfter && this.keysetPaginationState) {
      delete query.from
      query.search_after = this.searchAfter
    }

    if (postFilter) {
      query.post_filter = postFilter
    }

    const sort = this.buildSort(options)
    if (sort.length > 0) {
      query.sort = sort
    }

    if (aggregations) {
      if (postFilter) {
        const filteredAggs: Record<string, unknown> = {}
        for (const [key, agg] of Object.entries(aggregations)) {
          if ((agg as Record<string, unknown>).global !== undefined) {
            filteredAggs[key] = agg
          } else {
            filteredAggs[key] = {
              filter: postFilter,
              aggs: { [key]: agg }
            }
            aggregationsInPostFilter.add(key)
          }
        }
        query.aggs = filteredAggs
      } else {
        query.aggs = aggregations
      }
    }

    if (this.sourceFieldsValue) {
      query._source = this.sourceFieldsValue
    }

    if (this.trackTotalHitsValue) {
      query.track_total_hits = true
    }

    return { query, aggregationsInPostFilter }
  }

  private buildSort(options: LoadOptions = { sortOrder: null }): unknown[] {
    const sort: unknown[] = []

    if (options.sortField && options.sortOrder) {
      sort.push({ [options.sortField]: options.sortOrder })
    } else {
      const sortState = this.stateProvider.getSort()
      if (sortState) {
        sort.push({ [sortState.field]: sortState.order })
      } else if (this.defaultSortValue) {
        sort.push(...this.defaultSortValue)
      }
    }

    if (sort.length > 0 && !sort.some(s => '_id' in (s as Record<string, unknown>))) {
      sort.push({ _id: 'desc' })
    }

    return sort
  }

  load(options: LoadOptions = { sortOrder: null }): Promise<LoadResult<T>> {
    this.visibleLoad = this.request(options, false)
    return this.visibleLoad
  }

  refresh(options?: RefreshOptions): Promise<LoadResult<T>> {
    if (!options?.silent) return this.load()
    if (this.loading.value && this.visibleLoad) return this.visibleLoad
    return this.request({ sortOrder: null }, true)
  }

  private async request(options: LoadOptions, silent: boolean): Promise<LoadResult<T>> {
    const requestId = ++this.latestRequestId
    if (!silent) this.loading.value = true

    try {
      if (options.sortField && options.sortOrder) {
        this.stateProvider.setSort(options.sortField, options.sortOrder)
      }
      this.dropStaleCompositeCursors()
      this.beforeLoad?.(this)

      const { query, aggregationsInPostFilter } = this.buildRequest(options)

      const requestData = this.esIndex
        ? { index: this.esIndex, body: query }
        : query

      const rawResponse = await this.sendOncePerTick(requestData)
      const response = this.adaptResponse(rawResponse)
      if (isObject(response.aggregations)) wrappedByProvider.set(response.aggregations, aggregationsInPostFilter)

      const items = this.rowsOf(response)
      if (requestId === this.latestRequestId) {
        this.totalHits.value = response.hits.total.value
        this.items.value = items
        if (response.aggregations) {
          this.lastAggregations.value = response.aggregations
        }
        this.lastError.value = null
        this.pageLoaded = true
      }

      return { items }
    } catch (reason) {
      if (requestId === this.latestRequestId && !silent) this.lastError.value = toError(reason)
      throw reason
    } finally {
      if (requestId === this.latestRequestId) {
        this.loading.value = false
      }
    }
  }

  setSort(sort: SortState): void {
    if (sort.order) {
      this.stateProvider.setSort(sort.field, sort.order)
    }
  }

  getSort(): SortState | null {
    return this.stateProvider.getSort()
  }

  isLoading(): boolean {
    return this.loading.value
  }

  getError(): Error | null {
    return this.lastError.value
  }

  getCurrentItems(): T[] {
    return this.items.value
  }

  /**
   * Replace current items reactively without invoking the http client.
   * Does not touch sort, pagination, or aggregations.
   */
  setRows(newRows: T[]): void {
    this.items.value = newRows
  }

  getStateProvider(_key?: string): StateProvider {
    return this.stateProvider
  }

  /**
   * Set ES `from` offset (0-based).
   */
  setFrom(from: number): void {
    this.from = Math.max(0, from)
  }

  getTotalHits(): number {
    return this.totalHits.value
  }

  setElasticQuery(query: unknown): void {
    this.currentQuery = query
  }

  getElasticQuery(): unknown {
    return this.currentQuery
  }

  /**
   * Maps the state-provider filter `name` to a query clause on every load. Replaces a clause of the same name.
   */
  registerClause(name: string, buildClause: ElasticClauseFn): void {
    this.clauses.set(name, buildClause)
  }

  unregisterClause(name: string): void {
    this.clauses.delete(name)
  }

  setPostFilter(postFilter: unknown): void {
    this.currentPostFilter = postFilter
  }

  getPostFilter(): unknown {
    return this.currentPostFilter
  }

  getRequestBody(): unknown {
    const { query } = this.buildRequest()
    return this.esIndex
      ? { index: this.esIndex, body: query }
      : query
  }

  /**
   * Set aggregation config (for modifying composite after keys etc.)
   */
  setAggregations(aggs: Record<string, unknown>): void {
    this.aggregationsConfig = aggs
  }

  /**
   * Get current aggregation configuration
   */
  getAggregationConfig(): Record<string, unknown> | undefined {
    return this.aggregationsConfig
  }

  /**
   * Get aggregation results from last response
   */
  getAggregations(): Record<string, unknown> | undefined {
    return this.lastAggregations.value
  }

  /**
   * Result of one aggregation of the last response, without the `filter` wrapper a post filter adds.
   */
  getAggregation<R = unknown>(name: string): R | undefined {
    return ElasticSearchDataProvider.aggregation<R>({ aggregations: this.lastAggregations.value }, name)
  }

  /**
   * Position of a composite aggregation listed in `compositeCursors` (the first one by default), else `null`.
   */
  getCompositePagination(aggregation?: string): ElasticCompositePagination | null {
    const name = this.pagedAggregation(aggregation)
    if (name === null) return null
    const after = this.compositeAfter(name)
    const result = this.getAggregation<CompositeResult>(name)
    const configured = this.aggregationsConfig?.[name] as { composite?: { size?: number } } | undefined
    const pageSize = configured?.composite?.size ?? ELASTIC_COMPOSITE_SIZE
    const pageIsFull = (result?.buckets?.length ?? 0) >= pageSize
    const next = result?.after_key && pageIsFull ? result.after_key : null
    return { after, next, hasNextPage: next !== null, hasPreviousPage: after !== null }
  }

  /**
   * Loads the next page of a composite aggregation. Does nothing while a load runs or on the last page.
   * Never rejects: a failure is in `getError()`.
   */
  nextCompositePage(aggregation?: string): Promise<void> {
    const name = this.pagedAggregation(aggregation)
    const next = this.getCompositePagination(aggregation)?.next
    if (name === null || !next || this.loading.value) return Promise.resolve()
    this.stateProvider.setValue(compositeCursorKey(name), JSON.stringify(next))
    return this.load().then(() => {}, () => {})
  }

  /**
   * Drops the cursor of a composite aggregation and loads its first page. Never rejects.
   */
  firstCompositePage(aggregation?: string): Promise<void> {
    const name = this.pagedAggregation(aggregation)
    if (name !== null) this.dropCompositeCursor(name)
    return this.load().then(() => {}, () => {})
  }

  // --- Keyset pagination (supported by default) ---

  setKeysetPagination(state: KeysetPaginationState): void {
    this.keysetPaginationState = state
    this.searchAfter = state.cursor
  }

  getKeysetPagination(): KeysetPaginationState | null {
    return this.keysetPaginationState
  }

  // --- Offset pagination (supported by default) ---

  setOffsetPagination(state: OffsetPaginationState): void {
    this.offsetPaginationState.value = state
    this.from = (state.page - 1) * state.pageSize
  }

  getOffsetPagination(): OffsetPaginationState | null {
    const offset = this.offsetPaginationState.value
    if (!offset) return null
    return {
      ...offset,
      totalItems: this.totalHits.value,
      totalPages: offset.pageSize > 0 ? Math.ceil(this.totalHits.value / offset.pageSize) : 0
    }
  }

  /**
   * One aggregation of a response, without the `filter` wrapper the provider adds for a post filter.
   * For a response this provider loaded it removes exactly the wrappers of that request; in any other
   * response it removes a filter bucket (`doc_count` next to an object under the aggregation's own name).
   */
  static aggregation<R = unknown>(response: Pick<ElasticResponse, 'aggregations'>, name: string): R | undefined {
    const aggregations = response.aggregations
    const result = aggregations?.[name] as Record<string, unknown> | undefined
    if (!aggregations || result == null) return result as R | undefined
    const inPostFilter = wrappedByProvider.get(aggregations)
    const wrapped = inPostFilter ? inPostFilter.has(name) : isFilterBucketAround(result, name)
    return (wrapped ? result[name] ?? result : result) as R
  }

  // Static query builder helpers

  static buildMatchQuery(field: string, value: string): unknown {
    return { match: { [field]: value } }
  }

  static buildMultiMatchQuery(fields: string[], value: string): unknown {
    return { multi_match: { query: value, fields } }
  }

  static buildBoolQuery(options: {
    must?: unknown[]
    should?: unknown[]
    must_not?: unknown[]
    filter?: unknown[]
  }): unknown {
    return { bool: options }
  }

  static buildTermQuery(field: string, value: unknown): unknown {
    return { term: { [field]: value } }
  }

  /**
   * Clause builder for exact matches: `term` for one value, `terms` for a multi-value filter.
   */
  static termClause(field: string): ElasticClauseFn {
    return value => Array.isArray(value) ? { terms: { [field]: value } } : { term: { [field]: value } }
  }

  static buildRangeQuery(
    field: string,
    options: { gte?: unknown; lte?: unknown; gt?: unknown; lt?: unknown }
  ): unknown {
    return { range: { [field]: options } }
  }

  static buildTermsAggregation(field: string, size: number = 10): unknown {
    return { terms: { field, size } }
  }

  static buildDateHistogramAggregation(field: string, interval: string): unknown {
    return { date_histogram: { field, calendar_interval: interval } }
  }
}
