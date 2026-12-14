import {
  Grid,
  ArrayDataProvider,
  CallbackDataProvider,
  ElasticSearchDataProvider,
  InMemoryStateProvider,
  PagePagination,
  QueryParamsStateProvider,
  toQueryParams,
  useFilterField,
  useGridDataProvider,
  useGridState,
  useInfiniteScroll,
  useScrollAnchor,
  type CallbackDataProviderConfig,
  type CallbackLoadFn,
  type Column,
  type DataProvider,
  type ElasticCompositePagination,
  type ElasticResponse,
  type ElasticResponseAdapter,
  type ElasticResponseAdapterFn,
  type ElasticsearchDataProviderConfig,
  type FilterValue,
  type StateProvider,
  type ScrollAnchor,
  type UseInfiniteScrollReturn
} from '@einhasad-vue/datatable-vue'
import {
  createMockRouter,
  installIntersectionObserverMock,
  intersectionObserversOf,
  resetIntersectionObservers,
  triggerIntersection,
  waitForGridLoaded,
  type MockRouter
} from '@einhasad-vue/datatable-vue/testing'

interface Repo {
  id: number
  name: string
}

const provider = new ArrayDataProvider<Repo>({ items: [{ id: 1, name: 'grid' }] })
const columns: Column<Repo>[] = [{ key: 'name', label: 'Name', value: (repo) => repo.name }]

type GridProps = Parameters<typeof Grid<Repo>>[0]

export const validProps: GridProps = { dataProvider: provider, columns, showLoader: true }

// @ts-expect-error wrong prop type must not collapse to any
export const wrongPropType: GridProps = { dataProvider: provider, columns, showLoader: 'yes' }

// @ts-expect-error missing required prop must be reported
export const missingRequiredProp: GridProps = { columns }

export const typedProvider: DataProvider<Repo> = provider

// @ts-expect-error column value receives the item type
export const wrongColumn: Column<Repo> = { key: 'id', value: (repo) => repo.missing }

export const totalOrFooterText: Column<Repo> = {
  key: 'id',
  footer: () => 'No rows',
  footerComponent: (rows) => (rows.length > 0 ? { is: 'b', content: String(rows.length) } : null)
}

export { PagePagination }

const state: StateProvider = new InMemoryStateProvider()

export const filterValue: FilterValue | null = state.getFilter('status')

// @ts-expect-error a filter may hold several values
export const stringOnlyFilter: string | null = state.getFilter('status')

export const multipleField: string[] = useFilterField({ stateProvider: state, filterName: 'status', multiple: true }).currentValue.value

export const singleField: string | undefined = useFilterField({ stateProvider: state, filterName: 'name' }).currentValue.value

class StringTypedStateProvider extends InMemoryStateProvider {
  getFilter(key: string): string | null {
    const value = super.getFilter(key)
    return Array.isArray(value) ? value[0] : value
  }
}

export const customStateProvider: StateProvider = new StringTypedStateProvider()

export const stateOfInterface: StateProvider = typedProvider.getStateProvider()

export const stateOfArrayProvider: StateProvider = provider.getStateProvider()

export const stateOfCallbackProvider: StateProvider = new CallbackDataProvider<Repo>({ loadFn: () => Promise.resolve({ items: [] }) }).getStateProvider('default')

class ProviderWithKeyedState extends ArrayDataProvider<Repo> {
  getStateProvider(key: string): StateProvider {
    return key === 'other' ? state : super.getStateProvider()
  }
}

export const keyedProvider: DataProvider<Repo> = new ProviderWithKeyedState({ items: [] })

class ProviderWithoutState extends ArrayDataProvider<Repo> {
  // @ts-expect-error a data provider always has a state provider
  getStateProvider(): StateProvider | null {
    return null
  }
}

export const statelessProvider = new ProviderWithoutState({ items: [] })

export const requiredState: StateProvider = useGridState({ required: true })

export const optionalState: StateProvider | undefined = useGridState()

// @ts-expect-error without required the state provider may be missing
export const unsafeState: StateProvider = useGridState()

export const requiredDataProvider: DataProvider<Repo> = useGridDataProvider<Repo>({ required: true })

// @ts-expect-error without required the data provider may be missing
export const unsafeDataProvider: DataProvider<Repo> = useGridDataProvider<Repo>()

interface RepoEnvelope {
  data: Repo[]
  total: number
}

const restProvider = new CallbackDataProvider({
  params: { expand: 'owner' },
  dedupe: 'tick',
  loadFn: ({ params }): Promise<RepoEnvelope> => Promise.resolve({ data: [], total: Object.keys(params ?? {}).length }),
  responseAdapter: (response) => ({ items: response.data, pagination: { totalItems: response.total } })
})

export const restRows: Repo[] = restProvider.getCurrentItems()

export const restParams: Record<string, unknown> = restProvider.getParams()

export const plainProvider: DataProvider<Repo> = new CallbackDataProvider<Repo>({ loadFn: () => Promise.resolve({ items: [] }) })

// @ts-expect-error without a responseAdapter loadFn must resolve to a LoadResult
export const envelopeWithoutAdapter = new CallbackDataProvider<Repo>({ loadFn: (): Promise<RepoEnvelope> => Promise.resolve({ data: [], total: 0 }) })

// @ts-expect-error an envelope given as the second type argument needs a responseAdapter
export const typedEnvelopeWithoutAdapter = new CallbackDataProvider<Repo, RepoEnvelope>({ loadFn: () => Promise.resolve({ data: [], total: 0 }) })

// @ts-expect-error an envelope inferred from loadFn needs a responseAdapter
export const inferredEnvelopeWithoutAdapter = new CallbackDataProvider({ loadFn: (): Promise<RepoEnvelope> => Promise.resolve({ data: [], total: 0 }) })

export const typedEnvelopeProvider: DataProvider<Repo> = new CallbackDataProvider<Repo, RepoEnvelope>({
  loadFn: () => Promise.resolve({ data: [], total: 0 }),
  responseAdapter: (response) => ({ items: response.data, pagination: { totalItems: response.total } })
})

export const rowsInferredFromLoadFn: Repo[] = new CallbackDataProvider({
  loadFn: () => Promise.resolve({ items: [] as Repo[], pagination: { totalItems: 0 } })
}).getCurrentItems()

class EnvelopeProvider<T> extends CallbackDataProvider<T, unknown> {
  constructor(list: () => Promise<unknown>) {
    super({ loadFn: list, responseAdapter: (response) => ({ items: response as T[] }) })
  }
}

export const subclassedProvider: DataProvider<Repo> = new EnvelopeProvider<Repo>(() => Promise.resolve([]))

function providerOf<T>(loadFn: CallbackLoadFn<T>): CallbackDataProvider<T> {
  return new CallbackDataProvider<T>({ loadFn })
}

export const wrappedProvider: DataProvider<Repo> = providerOf<Repo>(() => Promise.resolve({ items: [] }))

const sharedConfig: CallbackDataProviderConfig<Repo> = { loadFn: () => Promise.resolve({ items: [] }) }

export const configuredProvider: CallbackDataProvider<Repo> = new CallbackDataProvider(sharedConfig)

export const queryParams: Record<string, FilterValue> = toQueryParams(state, {
  exclude: ['q'],
  sortFormat: (sort) => ({ orderBy: `${sort.field}:${sort.order}` })
})

// @ts-expect-error unknown sort format
export const unknownSortFormat = toQueryParams(state, { sortFormat: 'colon' })

export const silentRefresh: Promise<unknown> = typedProvider.refresh({ silent: true })

class ProviderWithPlainRefresh extends ArrayDataProvider<Repo> {
  refresh(): ReturnType<ArrayDataProvider<Repo>['refresh']> {
    return super.refresh()
  }
}

export const plainRefreshProvider: DataProvider<Repo> = new ProviderWithPlainRefresh({ items: [] })

const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 20, bufferSize: 100 })

export const scrollProvider: DataProvider<Repo> = scroll.dataProvider

export const scrollRows: Repo[] = scroll.items.value

export const scrollMore: Promise<void> = scroll.loadMore()

export const scrollProviderRetry: Promise<void> | undefined = scroll.dataProvider.retry?.()

export const providerWithOwnRetry: DataProvider<Repo> = Object.assign(new ArrayDataProvider<Repo>({ items: [] }), {
  retry: (): Promise<void> => Promise.resolve()
})

const dedupedScroll = useInfiniteScroll(provider, {
  mode: 'offset',
  pageSize: 20,
  silentRefresh: 'loaded-pages',
  rowKey: (repo) => repo.id
})

export const droppedRows: number = dedupedScroll.dropped.value

// @ts-expect-error rowKey receives the row type
export const wrongRowKey = useInfiniteScroll(provider, { mode: 'offset', pageSize: 20, rowKey: (repo) => repo.missing })

// @ts-expect-error silentRefresh has two values
export const wrongSilentRefresh = useInfiniteScroll(provider, { mode: 'offset', pageSize: 20, silentRefresh: 'all' })

const scrollAnchor = useScrollAnchor(() => document.querySelector<HTMLElement>('.box'), { rows: dedupedScroll.items, resetOn: dedupedScroll.loading })

export const capturedAnchor: ScrollAnchor | null = scrollAnchor.capture()

// @ts-expect-error mode is required
export const scrollWithoutMode = useInfiniteScroll(provider, { pageSize: 20 })

const sourceThatReadsItsList = new CallbackDataProvider<Repo>({
  loadFn: () => Promise.resolve({ items: annotatedList.items.value }),
  offsetPaginationFn: () => {}
})

export const annotatedList: UseInfiniteScrollReturn<Repo> = useInfiniteScroll(sourceThatReadsItsList, { mode: 'offset', pageSize: 20 })

const elasticProvider = new ElasticSearchDataProvider<Repo>({
  url: '/search',
  alwaysFilters: [{ term: { archived: false } }],
  filtersIn: 'query',
  clauses: { name: ElasticSearchDataProvider.termClause('name.keyword') },
  beforeLoad: (current) => current.setAggregations({ total: { value_count: { field: 'id' } } })
})
elasticProvider.registerClause('owner', (value) => (Array.isArray(value) ? null : { term: { owner: value } }))
elasticProvider.unregisterClause('owner')

export const elasticAsDataProvider: DataProvider<Repo> = elasticProvider

export const stateOfElasticProvider: StateProvider = elasticProvider.getStateProvider('default')

const unwrapResult: ElasticResponseAdapterFn<Repo> = (raw) => (raw as { result: ElasticResponse<Repo> }).result

export const elasticWithAdapterFunction: DataProvider<Repo> = new ElasticSearchDataProvider<Repo>({ url: '/search', responseAdapter: unwrapResult })

export const elasticWithInlineAdapter: DataProvider<Repo> = new ElasticSearchDataProvider<Repo>({
  url: '/search',
  responseAdapter: (raw) => (raw as { result: ElasticResponse<Repo> }).result
})

const adapterObject: ElasticResponseAdapter = { adapt: <T>(raw: unknown) => raw as ElasticResponse<T> }

export const elasticWithAdapterObject: DataProvider<Repo> = new ElasticSearchDataProvider<Repo>({ url: '/search', responseAdapter: adapterObject })

// @ts-expect-error the adapter function returns an Elasticsearch response
export const elasticWithWrongAdapter = new ElasticSearchDataProvider<Repo>({ url: '/search', responseAdapter: () => ({ items: [] }) })

export const untypedElasticConfig: ElasticsearchDataProviderConfig = { url: '/search' }

// @ts-expect-error unknown place for the filters
export const wrongFiltersIn: ElasticsearchDataProviderConfig = { url: '/search', filtersIn: 'must' }

const compositeProvider = new ElasticSearchDataProvider<Repo>({
  url: '/search',
  pageSize: 0,
  aggregations: { by_owner: { composite: { size: 50, sources: [{ owner: { terms: { field: 'owner' } } }] } } },
  compositeCursors: ['by_owner'],
  rows: response =>
    (ElasticSearchDataProvider.aggregation<{ buckets: { key: { owner: string } }[] }>(response, 'by_owner')?.buckets ?? [])
      .map((bucket, index) => ({ id: index, name: bucket.key.owner }))
})

export const compositePosition: ElasticCompositePagination | null = compositeProvider.getCompositePagination('by_owner')

export const nextCompositeKey: Record<string, unknown> | null | undefined = compositePosition?.next

export const compositePageChanges: Promise<void>[] = [
  compositeProvider.nextCompositePage(),
  compositeProvider.firstCompositePage('by_owner')
]

export const ownerBuckets: unknown[] = compositeProvider.getAggregation<{ buckets: unknown[] }>('by_owner')?.buckets ?? []

const mockRouter: MockRouter = createMockRouter({ 'search-status': 'open' }, '#grid')

export const routedState: StateProvider = new QueryParamsStateProvider({ router: mockRouter })

export const replacedLocations: number = mockRouter.replaced.length

export const restoreIntersectionObserver: () => void = installIntersectionObserverMock()

export const notifiedElements: number = triggerIntersection(document.body, false)

export const observedRoots: (Element | Document | null)[] = intersectionObserversOf(document.body).map(observer => observer.root)

resetIntersectionObservers()

export const gridLoaded: Promise<void> = waitForGridLoaded(document, { timeout: 50 })

// @ts-expect-error the timeout is a number of milliseconds
export const gridLoadedWithTextTimeout: Promise<void> = waitForGridLoaded(document, { timeout: 'soon' })
