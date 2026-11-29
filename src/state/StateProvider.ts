import type { SortState } from '../types'

export type FilterValue = string | string[]

/**
 * Reactive state object shared by all StateProvider implementations.
 * Vue tracks this automatically — no version counters needed.
 */
export interface ReactiveState {
  filters: Record<string, FilterValue>
  sort: SortState | null
}

/**
 * StateProvider interface for managing grid state (filters, sorting)
 * This separates state persistence from data fetching logic
 */
export interface StateProvider {
  getValue(key: string): FilterValue | null
  setValue(key: string, value: FilterValue): void
  deleteValue(key: string): void
  getAllValues(): Record<string, FilterValue>

  /**
   * Filter management
   */
  getFilter(key: string): FilterValue | null
  setFilter(key: string, value: FilterValue): void
  clearFilter(key: string): void
  getAllFilters(): Record<string, FilterValue>

  /**
   * Sort management
   */
  getSort(): SortState | null
  setSort(field: string, order: 'asc' | 'desc'): void
  clearSort(): void

  /**
   * Clear all state
   */
  clear(): void

  /**
   * Reactive state object — Vue tracks mutations automatically.
   * Grid.vue and consumers can watch/computed from this.
   */
  readonly state: ReactiveState
}
