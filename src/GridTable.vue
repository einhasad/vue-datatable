<template>
  <div
    class="grid-table-wrapper"
    :class="{ 'grid-table-wrapper--overlay': loaderMode === 'overlay', 'grid-table-wrapper--sticky-header': stickyHeader }"
  >
    <table class="grid-table">
      <thead>
        <tr class="grid-header-row">
          <th
            v-for="(column, colIndex) in visibleColumns"
            :key="column.sort || colIndex"
            class="grid-header-cell"
            :data-column-key="getColumnKey(column)"
            :aria-sort="ariaSortFor(column)"
          >
            <slot
              name="headerCell"
              :column="column"
              :col-index="colIndex"
              :sort-state="sortState"
              :on-sort="onSort"
            >
              <GridColumnHeader
                :column="column"
                :items="items"
                :sort-state="sortState"
                @sort="onSortSortState"
              />
            </slot>
          </th>
        </tr>
        <slot
          name="searchRow"
          :columns="visibleColumns"
          :state-provider="props.stateProvider"
        >
          <GridSearch
            v-if="props.stateProvider && hasFilterColumns"
            :columns="columns"
            :state-provider="props.stateProvider"
            :filter-components="filterComponents"
            @filter-change="emit('filterChange')"
          />
        </slot>
      </thead>
      <tbody>
        <template v-if="showsLoadingRow">
          <tr
            class="grid-loading-row"
            data-qa="grid-loading"
          >
            <td
              :colspan="visibleColumns.length"
              class="grid-loading-cell"
            >
              <div class="grid-loader">
                <slot name="loader">
                  <span>{{ loadingText }}</span>
                </slot>
              </div>
            </td>
          </tr>
        </template>
        <template v-else>
          <slot
            name="row"
            :items="items"
          >
            <template
              v-for="row in flatRows"
              :key="row.key"
            >
              <tr
                :data-qa="rowDataQaFor(row)"
                :data-row-key="row.key"
                :data-depth="row.depth"
                class="grid-row"
                v-bind="buildAttributes(getRowOptions(rowOptions, row.item))"
                :tabindex="onRowClick ? 0 : undefined"
                @click="handleRowClick(row.item)"
                @keydown="activateOnKey($event, onRowClick && (() => handleRowClick(row.item)))"
              >
                <td
                  v-for="({ column, shown, component }, colIndex) in cellsOf(row)"
                  :key="column.sort || colIndex"
                  class="grid-cell"
                  :data-column-key="getColumnKey(column)"
                  v-bind="buildAttributes(getCellOptions(column, row.item))"
                  :tabindex="column.action ? 0 : undefined"
                  @click="column.action && column.action(row.item)"
                  @keydown="activateOnKey($event, column.action && (() => column.action!(row.item)))"
                >
                  <template v-if="shown">
                    <ChevronIndent
                      v-if="column.expandToggle && (isExpandable || isExpandableItem(row.item, row.depth))"
                      :depth="row.depth"
                      :expanded="isExpandedItem(row.item, row.depth)"
                      :expandable="isExpandableItem(row.item, row.depth)"
                      @toggle="onToggle(row.item, row.depth)"
                    />
                    <DynamicComponent
                      v-if="component"
                      :options="component"
                    />
                    <span v-else>{{ getCellValue(column, row.item, row.flatIndex) }}</span>
                  </template>
                </td>
              </tr>
              <tr
                v-if="$slots.expandedRow && isExpandedItem(row.item, row.depth) && resolveRowKeyFn(row.item) !== undefined"
                :key="row.key + ':expanded'"
                :data-row-key="row.key"
                :data-depth="row.depth"
                class="grid-expanded-row"
              >
                <td
                  :colspan="visibleColumns.length"
                  class="grid-expanded-cell"
                >
                  <slot
                    name="expandedRow"
                    :item="row.item"
                    :depth="row.depth"
                    :row-key="resolveRowKeyFn(row.item)!"
                    :toggle="() => onToggle(row.item, row.depth)"
                  />
                </td>
              </tr>
            </template>
          </slot>

          <tr
            v-if="items.length === 0 && loaded"
            class="grid-empty-row"
          >
            <td
              :colspan="visibleColumns.length"
              class="grid-empty-cell"
            >
              <slot name="empty">
                {{ emptyText }}
              </slot>
            </td>
          </tr>
        </template>
      </tbody>
      <tfoot v-if="!showsLoadingRow && showFooter && hasFooter">
        <tr class="grid-footer-row">
          <td
            v-for="({ column, component }, colIndex) in footerCells"
            :key="column.sort || colIndex"
            class="grid-footer-cell"
            :data-column-key="getColumnKey(column)"
            v-bind="buildAttributes(getFooterOptions(column, items))"
          >
            <DynamicComponent
              v-if="component"
              :options="component"
            />
            <span v-else>{{ getFooterContent(column, items) }}</span>
          </td>
        </tr>
      </tfoot>
    </table>
    <div
      v-if="loaderMode === 'overlay'"
      class="grid-overlay"
      :class="{ 'grid-overlay--active': overlayActive }"
      data-qa="grid-overlay"
    >
      <slot
        name="overlay"
        :loading="overlayActive"
      >
        <span
          v-if="overlayActive"
          class="grid-overlay__label"
        >{{ loadingText }}</span>
      </slot>
    </div>
    <div
      class="grid-status"
      role="status"
      :style="VISUALLY_HIDDEN"
    >
      {{ loaderShown ? loadingText : '' }}
    </div>
  </div>
</template>

<script setup lang="ts" generic="T">
import { computed, watch } from 'vue'
import type { Column, ComponentOptions, FilterComponents, RowOptions, SortOrder, SortState, RowKey, RowStateProvider, RowContext } from './types'
import type { StateProvider } from './state/StateProvider'
import {
  getCellValue,
  shouldShowColumn,
  shouldShowCell,
  getCellComponent,
  getCellOptions,
  getRowOptions,
  getFooterContent,
  getFooterComponent,
  getFooterOptions,
  getColumnKey,
  buildAttributes
} from './utils'
import DynamicComponent from './DynamicComponent.vue'
import GridColumnHeader from './GridColumnHeader.vue'
import GridSearch from './GridSearch.vue'
import ChevronIndent from './ChevronIndent.vue'
import { InMemoryRowStateProvider } from './rowState/InMemoryRowStateProvider'
import { warnOnceInDev } from './devWarning'


const props = withDefaults(defineProps<{
  columns: Column<T>[]
  items: T[]
  stateProvider?: StateProvider
  loading?: boolean
  loaded?: boolean
  showLoader?: boolean
  loaderMode?: 'replace' | 'overlay'
  showFooter?: boolean
  emptyText?: string
  loadingText?: string
  rowOptions?: (model: T) => RowOptions
  onRowClick?: (model: T) => void
  onSort?: (field: string, order: SortOrder) => void
  sortState?: SortState | null
  rowKeyField?: string
  resolveRowKey?: (item: T) => RowKey | undefined
  resolveChildren?: (item: T) => T[] | undefined
  isExpandable?: (item: T, depth: number) => boolean
  rowStateProvider?: RowStateProvider
  filterComponents?: FilterComponents
  rowDataQa?: 'index' | 'key'
  stickyHeader?: boolean
}>(), {
  loading: false,
  loaded: true,
  showLoader: true,
  loaderMode: 'replace',
  showFooter: true,
  emptyText: 'No results found',
  loadingText: 'Loading...',
  rowKeyField: 'id',
  rowDataQa: 'index',
  stickyHeader: false
})

const emit = defineEmits<{
  filterChange: []
  expand: [item: T, ctx: { depth: number; rowKey: RowKey }]
  collapse: [item: T, ctx: { depth: number; rowKey: RowKey }]
}>()

const VISUALLY_HIDDEN = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  margin: '-1px',
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap'
} as const

const fallbackRowKey = (item: T): RowKey | undefined => {
  if (item != null && typeof item === 'object') {
    const v = (item as Record<string, unknown>)[props.rowKeyField]
    if (typeof v === 'string' || typeof v === 'number') return v
  }
  return undefined
}

const fallbackChildren = (_item: T): T[] | undefined => undefined

const resolveRowKeyFn = computed(() => props.resolveRowKey ?? fallbackRowKey)
const resolveChildrenFn = computed(() => props.resolveChildren ?? fallbackChildren)
const rowStateProviderEffective = computed(() => props.rowStateProvider ?? new InMemoryRowStateProvider())

function isExpandableItem(item: T, depth: number): boolean {
  return props.isExpandable ? props.isExpandable(item, depth) : Boolean(props.resolveChildren)
}

function isExpandedItem(item: T, depth: number): boolean {
  const k = resolveRowKeyFn.value(item)
  if (k === undefined) return false
  if (props.isExpandable && !props.isExpandable(item, depth)) return false
  return rowStateProviderEffective.value.get(k, 'expanded') === true
}

function buildRowContext(item: T, depth: number): RowContext | undefined {
  const k = resolveRowKeyFn.value(item)
  if (k === undefined) return undefined
  const provider = rowStateProviderEffective.value
  return {
    depth,
    rowKey: k,
    isExpanded: isExpandedItem(item, depth),
    isExpandable: isExpandableItem(item, depth),
    toggle: () => onToggle(item, depth),
    rowState: {
      get: (flag) => provider.get(k, flag),
      set: (flag, value) => provider.set(k, flag, value),
      toggle: (flag) => provider.toggle(k, flag),
      delete: (flag) => provider.delete(k, flag),
    },
  }
}

function onToggle(item: T, depth: number): void {
  const k = resolveRowKeyFn.value(item)
  if (k === undefined) return
  if (props.isExpandable && !props.isExpandable(item, depth)) return
  const provider = rowStateProviderEffective.value
  const wasExpanded = provider.get(k, 'expanded') === true
  provider.toggle(k, 'expanded')
  const ctx = { depth, rowKey: k }
  if (wasExpanded) {
    emit('collapse', item, ctx)
  } else {
    emit('expand', item, ctx)
  }
}

const UNDEFINED_ROW_KEY_WARNING =
  'rowKey returned undefined for an item — row-state features (expansion, selection, etc.) ' +
  "won't persist across pagination/filter. Provide :row-key=\"(item) => item.someId\"."

interface FlatRow { item: T; depth: number; key: string; flatIndex: number }

const flatRows = computed<FlatRow[]>(() => {
  const out: FlatRow[] = []
  let flat = 0
  const walk = (items: readonly T[], depth: number, prefix: string): void => {
    items.forEach((item, idx) => {
      const k = resolveRowKeyFn.value(item)
      if (k === undefined) warnOnceInDev(UNDEFINED_ROW_KEY_WARNING)
      const key = `${prefix}${k ?? `__idx_${idx}`}`
      out.push({ item, depth, key, flatIndex: flat++ })
      if (isExpandedItem(item, depth)) {
        const children = resolveChildrenFn.value(item)
        if (children?.length) walk(children, depth + 1, `${key}/`)
      }
    })
  }
  walk(props.items, 0, '')
  return out
})

interface RowCell {
  column: Column<T>
  shown: boolean
  component: ComponentOptions | null
}

function cellsOf(row: FlatRow): RowCell[] {
  const rowContext = hasComponentColumn.value ? buildRowContext(row.item, row.depth) : undefined
  return visibleColumns.value.map((column) => {
    const shown = shouldShowCell(column, row.item)
    return { column, shown, component: shown ? getCellComponent(column, row.item, row.flatIndex, rowContext) : null }
  })
}

function rowDataQaFor(row: FlatRow): string {
  if (props.rowDataQa === 'index') return `row-${row.flatIndex}`
  const ownKey = resolveRowKeyFn.value(row.item)
  return ownKey === undefined ? `row-index-${row.flatIndex}` : `row-${ownKey}`
}

watch(
  () => props.items,
  (newItems) => {
    for (const item of newItems) {
      if (!isExpandedItem(item, 0)) continue
      const children = resolveChildrenFn.value(item)
      if (children && children.length > 0) continue
      const k = resolveRowKeyFn.value(item)
      if (k === undefined) continue
      emit('expand', item, { depth: 0, rowKey: k })
    }
  },
  { immediate: true, flush: 'post' }
)


const loaderShown = computed(() => props.loading && props.showLoader)

const overlayActive = computed(() => loaderShown.value && props.loaderMode === 'overlay' && props.items.length > 0)

const showsLoadingRow = computed(() => loaderShown.value && !overlayActive.value)

const visibleColumns = computed(() => {
  return props.columns.filter(column => shouldShowColumn(column))
})

const hasComponentColumn = computed(() => visibleColumns.value.some(column => column.component))

const hasFooter = computed(() => {
  return visibleColumns.value.some(column => column.footer ?? column.footerComponent)
})

const footerCells = computed(() => {
  return visibleColumns.value.map(column => ({ column, component: getFooterComponent(column, props.items) }))
})

const hasFilterColumns = computed(() => {
  return visibleColumns.value.some(column => column.filter)
})

function handleRowClick(item: T): void {
  if (props.onRowClick) {
    props.onRowClick(item)
  }
}

function ariaSortFor(column: Column<T>): 'ascending' | 'descending' | 'none' | undefined {
  if (!column.sort) return undefined
  if (props.sortState?.field !== column.sort) return 'none'
  if (props.sortState.order === 'asc') return 'ascending'
  if (props.sortState.order === 'desc') return 'descending'
  return 'none'
}

function activateOnKey(event: KeyboardEvent, handler: (() => void) | undefined | false): void {
  if (!handler || event.target !== event.currentTarget) return
  if (event.key !== 'Enter' && event.key !== ' ') return
  event.preventDefault()
  handler()
}

function onSortSortState(newSort: SortState): void {
  if (props.onSort) {
    props.onSort(newSort.field, newSort.order)
  }
}
</script>
