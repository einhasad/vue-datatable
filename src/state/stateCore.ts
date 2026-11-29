import { reactive } from 'vue'
import type { FilterValue, ReactiveState } from './StateProvider'
import type { SortState } from '../types'

export interface StateCore {
  state: ReactiveState
  getFilter(key: string): FilterValue | null
  setFilterValue(key: string, value: FilterValue): void
  clearFilterValue(key: string): void
  getAllFilters(): Record<string, FilterValue>
  getSort(): SortState | null
  setSortValue(field: string, order: 'asc' | 'desc'): void
  clearSortValue(): void
  clearAllValues(): void
}

export function normalizeFilterValue(value: FilterValue | null | undefined): FilterValue | null {
  if (value == null || value === '') return null
  if (!Array.isArray(value)) return value
  if (value.every(entry => entry === '')) return null
  return value.length === 1 ? value[0] : [...value]
}

export function sameFilterValue(a: FilterValue | null, b: FilterValue | null): boolean {
  if (!Array.isArray(a) || !Array.isArray(b)) return a === b
  return a.length === b.length && a.every((entry, index) => entry === b[index])
}

export function firstFilterValue(value: FilterValue | null | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? ''
}

function detached(value: FilterValue): FilterValue {
  return Array.isArray(value) ? [...value] : value
}

export function createStateCore(): StateCore {
  const state: ReactiveState = reactive({
    filters: {} as Record<string, FilterValue>,
    sort: null as SortState | null,
  })

  return {
    state,

    getFilter(key: string): FilterValue | null {
      const value = state.filters[key] as FilterValue | undefined
      return value ? detached(value) : null
    },

    setFilterValue(key: string, value: FilterValue): void {
      const normalized = normalizeFilterValue(value)
      if (normalized === null) {
        delete state.filters[key]
      } else {
        state.filters[key] = normalized
      }
    },

    clearFilterValue(key: string): void {
      delete state.filters[key]
    },

    getAllFilters(): Record<string, FilterValue> {
      return Object.fromEntries(Object.entries(state.filters).map(([key, value]) => [key, detached(value)]))
    },

    getSort(): SortState | null {
      return state.sort
    },

    setSortValue(field: string, order: 'asc' | 'desc'): void {
      state.sort = { field, order }
    },

    clearSortValue(): void {
      state.sort = null
    },

    clearAllValues(): void {
      Object.keys(state.filters).forEach(key => delete state.filters[key])
      state.sort = null
    },
  }
}
