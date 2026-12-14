<template>
  <div
    class="grid"
    data-qa="grid"
    :data-loaded="loadedOnce ? 'true' : undefined"
    :aria-busy="loading || !loadedOnce"
  >
    <slot
      name="toolbar"
      :loading="loading"
    />

    <slot
      name="search"
      :provider="dataProvider"
      :loading="loading"
    />

    <div
      v-if="$slots.error && error"
      ref="errorRegion"
      class="grid-error"
      :role="errorRegionRole"
      data-qa="grid-error"
    >
      <slot
        name="error"
        :error="error"
        :retry="retry"
      />
    </div>

    <slot
      name="table"
      :items="items"
      :loading="loading"
      :loaded="loadedOnce"
      :columns="columns"
      :row-options="rowOptions"
      :on-row-click="props.onRowClick"
      :on-sort="handleSort"
      :sort-state="sortState"
    >
      <GridTable
        :columns="columns"
        :items="items"
        :state-provider="stateProvider"
        :loading="loading"
        :loaded="loadedOnce && !($slots.error && error)"
        :show-loader="showLoader"
        :loader-mode="loaderMode"
        :show-footer="showFooter"
        :empty-text="emptyText"
        :loading-text="loadingText"
        :row-options="rowOptions"
        :on-row-click="props.onRowClick"
        :row-key-field="rowKeyField"
        :sort-state="sortState"
        :on-sort="handleSort"
        :resolve-row-key="resolveRowKey"
        :resolve-children="resolveChildren"
        :is-expandable="isExpandable"
        :row-state-provider="rowStateProvider"
        :filter-components="filterComponents"
        :row-data-qa="rowDataQa"
        :sticky-header="stickyHeader"
        @expand="(item, ctx) => emit('expand', item, ctx)"
        @collapse="(item, ctx) => emit('collapse', item, ctx)"
      >
        <template
          v-if="$slots.searchRow"
          #searchRow="slotProps"
        >
          <slot
            name="searchRow"
            v-bind="slotProps"
          />
        </template>

        <template
          v-if="$slots.headerCell"
          #headerCell="{ column, colIndex, sortState: hcSortState, onSort: hcOnSort }"
        >
          <slot
            name="headerCell"
            :column="column"
            :col-index="colIndex"
            :sort-state="hcSortState ?? null"
            :on-sort="hcOnSort ?? handleSort"
          />
        </template>

        <template
          v-if="$slots.row"
          #row="{ items: rowItems }"
        >
          <slot
            name="row"
            :items="rowItems"
          />
        </template>

        <template
          v-if="$slots.empty"
          #empty
        >
          <slot name="empty" />
        </template>

        <template
          v-if="$slots.loader"
          #loader
        >
          <slot name="loader" />
        </template>

        <template
          v-if="$slots.overlay"
          #overlay="slotProps"
        >
          <slot
            name="overlay"
            v-bind="slotProps"
          />
        </template>

        <template
          v-if="$slots.expandedRow"
          #expandedRow="slotProps"
        >
          <slot
            name="expandedRow"
            v-bind="slotProps"
          />
        </template>
      </GridTable>
    </slot>

    <slot
      v-if="paginationState"
      name="pagination"
      :pagination="paginationState"
      :set-page="handleSetPage"
      :keyset="keysetState"
      :has-more="hasMore"
      :load-more="loadMore"
      :loading="loading"
    />
  </div>
</template>

<script setup lang="ts" generic="T">
import { computed, provide } from 'vue'
import type { Column, FilterComponents, RowOptions, SortState, SortOrder, PaginationInfo, KeysetPaginationState, DataProvider, RowKey, RowStateProvider } from './types'
import type { StateProvider } from './state'
import GridTable from './GridTable.vue'
import { useGridState } from './composables/useGridState'
import { useSingleLiveRegion } from './composables/useSingleLiveRegion'
import { provideGridDataProvider } from './dataProvider'
import { provideGridState } from './gridState'
import { rowStateInjectionKey } from './rowState/injection'
import { InMemoryRowStateProvider } from './rowState/InMemoryRowStateProvider'

const props = withDefaults(defineProps<{
  dataProvider: DataProvider<T>
  columns: Column<T>[]
  rowOptions?: (model: T) => RowOptions
  onRowClick?: (model: T) => void
  showLoader?: boolean
  loaderMode?: 'replace' | 'overlay'
  showFooter?: boolean
  emptyText?: string
  loadingText?: string
  autoLoad?: boolean
  rowKeyField?: string
  /** Row identity resolver used by RowStateProvider. Falls back to item[rowKeyField]. */
  rowKey?: (item: T) => RowKey | undefined
  /** Where to find a row's nested children (string field name or accessor). Default 'children'. */
  childrenField?: string | ((item: T) => T[] | undefined)
  /** RowStateProvider instance. Defaults to a fresh InMemoryRowStateProvider per Grid. */
  rowStateProvider?: RowStateProvider
  isExpandable?: (item: T, depth: number) => boolean
  filterComponents?: FilterComponents
  rowDataQa?: 'index' | 'key'
  /** Keeps the header row at the top of the scroll box the grid is in. */
  stickyHeader?: boolean
}>(), {
  showLoader: true,
  loaderMode: 'replace',
  showFooter: true,
  emptyText: 'No results found',
  loadingText: 'Loading...',
  autoLoad: true,
  rowKeyField: 'id',
  childrenField: 'children',
  rowDataQa: 'index',
  stickyHeader: false,
})

const emit = defineEmits<{
  loaded: []
  error: [error: Error]
  expand: [item: T, ctx: { depth: number; rowKey: RowKey }]
  collapse: [item: T, ctx: { depth: number; rowKey: RowKey }]
}>()

const rowStateProvider = props.rowStateProvider ?? new InMemoryRowStateProvider()
provide(rowStateInjectionKey, rowStateProvider)

const resolveRowKey = computed<(item: T) => RowKey | undefined>(() => {
  if (props.rowKey) return props.rowKey
  const field = props.rowKeyField
  return (item: T) => {
    if (item != null && typeof item === 'object') {
      const v = (item as Record<string, unknown>)[field]
      if (typeof v === 'string' || typeof v === 'number') return v
    }
    return undefined
  }
})

const resolveChildren = computed<(item: T) => T[] | undefined>(() => {
  const cf = props.childrenField
  if (typeof cf === 'function') return cf
  return (item: T) => {
    if (item != null && typeof item === 'object') {
      const v = (item as Record<string, unknown>)[cf]
      if (Array.isArray(v)) return v as T[]
    }
    return undefined
  }
})

defineSlots<{
  toolbar?: (props: { loading: boolean }) => void
  search?: (props: { provider: DataProvider<T>, loading: boolean }) => void
  table?: (props: { items: T[], loading: boolean, loaded: boolean, columns: Column<T>[], rowOptions: ((model: T) => RowOptions) | undefined, onRowClick: ((model: T) => void) | undefined, onSort: (field: string, order: SortOrder) => void, sortState: SortState | null }) => void
  searchRow?: (props: { columns: Column<T>[], stateProvider: StateProvider | undefined }) => void
  headerCell?: (props: { column: Column<T>, colIndex: number, sortState: SortState | null, onSort: (field: string, order: SortOrder) => void }) => void
  row?: (props: { items: T[] }) => void
  empty?: () => void
  loader?: () => void
  overlay?: (props: { loading: boolean }) => void
  error?: (props: { error: Error, retry: () => Promise<void> }) => void
  expandedRow?: (props: { item: T, depth: number, rowKey: RowKey, toggle: () => void }) => void
  pagination?: (props: { pagination: PaginationInfo, setPage: (page: number) => Promise<void>, keyset: KeysetPaginationState | null, hasMore: boolean, loadMore: () => Promise<void>, loading: boolean }) => void
}>()

const stateProvider = computed<StateProvider | undefined>(() => {
  return (props.dataProvider.getStateProvider('default') as StateProvider | null) ?? undefined
})

provideGridDataProvider(props.dataProvider)
provideGridState(stateProvider.value)

const { items, loading, loadedOnce, error, retry, sortState, paginationState, keysetState, hasMore, loadMore, handleSort, handleSetPage } = useGridState<T>({
  dataProvider: props.dataProvider,
  stateProvider,
  autoLoad: props.autoLoad,
  emit,
})

const { region: errorRegion, role: errorRegionRole } = useSingleLiveRegion()
</script>
