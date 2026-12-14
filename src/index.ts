/**
 * Grid - Framework-agnostic Vue 3 Grid Library
 *
 * A flexible, configurable grid component library for Vue 3 applications
 * with custom data providers and extensive customization
 */

// Components
export { default as Grid } from './Grid.vue'
export { default as ResetButton } from './ResetButton.vue'
export { default as GridTable } from './GridTable.vue'
export { default as DynamicComponent } from './DynamicComponent.vue'
export { default as GridColumnHeader } from './GridColumnHeader.vue'
export { default as GridSearch } from './GridSearch.vue'
export { default as PagePagination } from './PagePagination.vue'
export { default as ScrollPagination } from './ScrollPagination.vue'
export type { ScrollPaginationInfo } from './ScrollPagination.vue'

// Data Providers
export { CallbackDataProvider } from './providers/CallbackDataProvider'
export type {
  CallbackDataProviderConfig,
  CallbackLoadFn,
  CallbackSortFn,
  CallbackKeysetPaginationFn,
  CallbackOffsetPaginationFn,
  CallbackResponseAdapter,
  CallbackDedupe
} from './providers/CallbackDataProvider'
export { ArrayDataProvider } from './providers/ArrayDataProvider'
export type { ArrayDataProviderConfig } from './providers/ArrayDataProvider'
export { ElasticSearchDataProvider, DefaultElasticResponseAdapter } from './providers/ElasticSearchDataProvider.ts'
export type {
  ElasticsearchDataProviderConfig,
  ElasticResponseAdapter,
  ElasticResponseAdapterFn,
  ElasticQuery,
  ElasticResponse,
  ElasticHttpClient,
  ElasticClauseFn,
  ElasticCompositePagination
} from './providers/ElasticSearchDataProvider.ts'

// State Providers
export type { StateProvider, ReactiveState, FilterValue } from './state'
export {
  InMemoryStateProvider,
  QueryParamsStateProvider,
  LocalStorageStateProvider,
  HashStateProvider
} from './state'
export type {
  QueryParamsStateProviderConfig,
  LocalStorageStateProviderConfig,
  HashStateProviderConfig
} from './state'
export { toQueryParams } from './state'
export type { ToQueryParamsOptions, QuerySortFormat, QuerySort } from './state'

// Row State (per-row flags: expansion, selection, etc.)
export { InMemoryRowStateProvider, rowStateInjectionKey } from './rowState'

// Composables
export { useFilterField } from './composables/useFilterField'
export type {
  UseFilterFieldOptions,
  UseFilterFieldReturn,
  UseMultipleFilterFieldOptions,
  UseMultipleFilterFieldReturn
} from './composables/useFilterField'
export { useRowState } from './composables/useRowState'
export type { UseRowStateOptions, UseRowStateReturn } from './composables/useRowState'
export { useRowSelection } from './composables/useRowSelection'
export type { UseRowSelectionOptions, UseRowSelectionReturn } from './composables/useRowSelection'
export { useInfiniteScroll } from './composables/useInfiniteScroll'
export type { UseInfiniteScrollOptions, UseInfiniteScrollReturn } from './composables/useInfiniteScroll'
export { useScrollAnchor } from './composables/useScrollAnchor'
export type { ScrollAnchor, UseScrollAnchorOptions, UseScrollAnchorReturn } from './composables/useScrollAnchor'
export { selectionColumn } from './selectionColumn'
export type { SelectionColumnOptions } from './selectionColumn'

// Dependency Injection
export { provideGridState, useGridState } from './gridState'
export { provideGridDataProvider, useGridDataProvider } from './dataProvider'

// Types and Interfaces
export type {
  DataProvider,
  DataProviderConfig,
  LoadOptions,
  LoadResult,
  RefreshOptions,
  SortState,
  SortOrder,
  RouterLike,
  RouteLocation,
  Column,
  ComponentOptions,
  Filter,
  FilterComponentProps,
  FilterComponents,
  RowOptions,
  PaginationInfo,
  KeysetPaginationState,
  KeysetPosition,
  OffsetPaginationState,
  RowKey,
  RowStateProvider,
  RowStateScoped,
  RowContext,
} from './types'

// Utilities
export {
  getCellValue,
  getColumnLabel,
  shouldShowColumn,
  shouldShowCell,
  getCellComponent,
  getCellOptions,
  getRowOptions,
  getFooterContent,
  getFooterComponent,
  getFooterOptions,
  getColumnKey,
  buildAttributes,
  mergeClasses,
  normalizeStyle
} from './utils'
