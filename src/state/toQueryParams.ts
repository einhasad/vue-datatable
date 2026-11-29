import type { FilterValue, StateProvider } from './StateProvider'

const PAGE_STATE_KEY = 'page'
const SORT_PARAM = 'sort'

export interface QuerySort {
  field: string
  order: 'asc' | 'desc'
}

export type QuerySortFormat =
  | 'signed'
  | 'field-order'
  | ((sort: QuerySort) => Record<string, FilterValue>)

export interface ToQueryParamsOptions {
  /** Filter names to leave out. `'sort'` also leaves out the sort. */
  exclude?: string[]
  /**
   * How the sort is written. `'signed'` (default): `sort=-name` / `sort=name`.
   * `'field-order'`: `sort=name&order=desc`. A function returns the params to merge.
   */
  sortFormat?: QuerySortFormat
}

export function activeFilters(stateProvider: StateProvider, exclude: Iterable<string> = []): Record<string, FilterValue> {
  const excluded = new Set([PAGE_STATE_KEY, ...exclude])
  return Object.fromEntries(
    Object.entries(stateProvider.getAllFilters())
      .filter(([key, value]) => !excluded.has(key) && value.length > 0)
  )
}

function sortParams(sort: QuerySort, format: QuerySortFormat): Record<string, FilterValue> {
  if (typeof format === 'function') return format(sort)
  if (format === 'field-order') return { sort: sort.field, order: sort.order }
  return { sort: sort.order === 'desc' ? `-${sort.field}` : sort.field }
}

/**
 * The filters and the sort of a state provider as flat request params.
 * The reserved `page` key is never included: take the page from the pagination state.
 */
export function toQueryParams(stateProvider: StateProvider, options: ToQueryParamsOptions = {}): Record<string, FilterValue> {
  const exclude = options.exclude ?? []
  const params = activeFilters(stateProvider, exclude)
  const sort = stateProvider.getSort()
  if (!sort?.order || exclude.includes(SORT_PARAM)) return params
  return { ...params, ...sortParams({ field: sort.field, order: sort.order }, options.sortFormat ?? 'signed') }
}
