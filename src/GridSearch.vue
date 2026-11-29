<template>
  <tr class="grid-search-row">
    <td
      v-for="{ column, key, controlType, component } in searchCells"
      :key="key"
      class="grid-search-cell"
      :data-column-key="getColumnKey(column)"
    >
      <component
        :is="component"
        v-if="column.filter && component"
        :filter="column.filter"
        :state-provider="stateProvider"
      />
      <div
        v-else-if="controlType === 'text'"
        class="grid-search-input-wrap"
        :class="{ 'is-active': getFilterValue(column).length > 0 }"
      >
        <svg
          class="grid-search-input-wrap__icon"
          width="14"
          height="14"
          viewBox="0 0 14 14"
          fill="none"
          aria-hidden="true"
        >
          <circle
            cx="6"
            cy="6"
            r="4"
            stroke="currentColor"
            stroke-width="1.25"
          />
          <path
            d="M9 9L12 12"
            stroke="currentColor"
            stroke-width="1.25"
            stroke-linecap="round"
          />
        </svg>
        <input
          type="text"
          class="grid-search-input"
          :value="getFilterValue(column)"
          :placeholder="getPlaceholder(column)"
          :aria-label="getAccessibleName(column)"
          @change="handleInput(column, ($event.target as HTMLInputElement).value)"
        >
      </div>
      <select
        v-else-if="controlType === 'select'"
        class="grid-search-select"
        :value="getFilterValue(column)"
        :aria-label="getAccessibleName(column)"
        @change="handleInput(column, ($event.target as HTMLSelectElement).value)"
      >
        <option value="">
          All
        </option>
        <option
          v-for="opt in getFilterOptions(column)"
          :key="opt.value"
          :value="opt.value"
        >
          {{ opt.label }}
        </option>
      </select>
    </td>
  </tr>
</template>

<script setup lang="ts" generic="T">
import { computed, type Component } from 'vue'
import type { Column, FilterComponents } from './types'
import type { StateProvider } from './state/StateProvider'
import { firstFilterValue } from './state/stateCore'
import { shouldShowColumn, getColumnLabel, getColumnKey } from './utils'
import { warnOnceInDev } from './devWarning'

interface SearchCell<T> {
  column: Column<T>
  key: string
  controlType?: string
  component?: Component
}

const props = defineProps<{
  columns: Column<T>[]
  stateProvider: StateProvider
  filterComponents?: FilterComponents
}>()

const emit = defineEmits<{
  filterChange: []
}>()

const BUILT_IN_TYPES = ['text', 'select']

const visibleColumns = computed(() => {
  return props.columns.filter(column => shouldShowColumn(column))
})

const searchCells = computed<SearchCell<T>[]>(() => {
  const occurrences = new Map<string, number>()
  return visibleColumns.value.map((column, colIndex) => {
    if (!column.filter) return { column, key: `column-${colIndex}` }
    const name = getFilterKey(column)
    const occurrence = occurrences.get(name) ?? 0
    occurrences.set(name, occurrence + 1)
    const controlType = shownType(column.filter.type)
    return { column, key: `filter-${name}-${occurrence}`, controlType, component: registeredComponent(controlType) }
  })
})

function shownType(type: string | undefined): string {
  if (type === undefined) return 'text'
  if (registeredComponent(type) || BUILT_IN_TYPES.includes(type)) return type
  warnOnceInDev(
    `No filter component is registered for filter type "${type}". The filter row shows the text input for it. ` +
    'Register a component under that type in filterComponents.'
  )
  return 'text'
}

function registeredComponent(type: string): Component | undefined {
  const registry = props.filterComponents
  return registry && Object.prototype.hasOwnProperty.call(registry, type) ? registry[type] : undefined
}

function getFilterKey(column: Column<T>): string {
  return column.filter?.name ?? column.key ?? column.sort ?? ''
}

function getPlaceholder(column: Column<T>): string {
  const placeholder = column.filter?.placeholder
  return typeof placeholder === 'string' ? placeholder : getColumnLabel(column, [])
}

function getAccessibleName(column: Column<T>): string {
  const name = getColumnLabel(column, []) || getFilterKey(column)
  return name ? `Filter by ${name}` : 'Filter'
}

function getFilterValue(column: Column<T>): string {
  return firstFilterValue(props.stateProvider.getFilter(getFilterKey(column)))
}

function handleInput(column: Column<T>, value: string): void {
  const key = getFilterKey(column)
  if (value.trim()) {
    props.stateProvider.setFilter(key, value)
  } else {
    props.stateProvider.clearFilter(key)
  }
  emit('filterChange')
}

function getFilterOptions(column: Column<T>): Array<{ value: string; label: string }> {
  const filter = column.filter
  if (filter && 'options' in filter && Array.isArray(filter.options)) {
    return filter.options as Array<{ value: string; label: string }>
  }
  return []
}
</script>
