import { computed, type ComputedRef } from 'vue'
import type { DataProvider, RowKey, RowStateProvider } from '../types'
import { InMemoryRowStateProvider } from '../rowState/InMemoryRowStateProvider'
import { defaultRowKey } from './useRowState'

export interface UseRowSelectionOptions<T> {
  dataProvider: DataProvider<T>
  rowKey?: (item: T) => RowKey | undefined
  rowStateProvider?: RowStateProvider
  flag?: string
}

export interface UseRowSelectionReturn<T> {
  rowStateProvider: RowStateProvider
  selectedKeys: ComputedRef<RowKey[]>
  allOnPageSelected: ComputedRef<boolean>
  someOnPageSelected: ComputedRef<boolean>
  rowKeyOf(item: T): RowKey | undefined
  isSelected(item: T): boolean
  toggle(item: T, selected?: boolean): void
  togglePage(selected?: boolean): void
  clear(): void
}

export function useRowSelection<T = unknown>(options: UseRowSelectionOptions<T>): UseRowSelectionReturn<T> {
  const rowStateProvider = options.rowStateProvider ?? new InMemoryRowStateProvider()
  const rowKeyOf = options.rowKey ?? defaultRowKey
  const flag = options.flag ?? 'selected'

  const pageKeys = computed<RowKey[]>(() => {
    return options.dataProvider.getCurrentItems()
      .map(item => rowKeyOf(item))
      .filter((key): key is RowKey => key !== undefined)
  })

  function isKeySelected(key: RowKey): boolean {
    return rowStateProvider.get(key, flag) === true
  }

  function setKeySelected(key: RowKey, selected: boolean): void {
    if (selected) {
      rowStateProvider.set(key, flag, true)
    } else {
      rowStateProvider.delete(key, flag)
    }
  }

  const selectedKeys = computed<RowKey[]>(() => rowStateProvider.entries(flag))
  const selectedOnPage = computed(() => pageKeys.value.filter(isKeySelected).length)
  const allOnPageSelected = computed(() => pageKeys.value.length > 0 && selectedOnPage.value === pageKeys.value.length)
  const someOnPageSelected = computed(() => selectedOnPage.value > 0 && selectedOnPage.value < pageKeys.value.length)

  return {
    rowStateProvider,
    selectedKeys,
    allOnPageSelected,
    someOnPageSelected,
    rowKeyOf,
    isSelected(item: T): boolean {
      const key = rowKeyOf(item)
      return key !== undefined && isKeySelected(key)
    },
    toggle(item: T, selected?: boolean): void {
      const key = rowKeyOf(item)
      if (key === undefined) return
      setKeySelected(key, selected ?? !isKeySelected(key))
    },
    togglePage(selected?: boolean): void {
      const target = selected ?? !allOnPageSelected.value
      for (const key of pageKeys.value) setKeySelected(key, target)
    },
    clear(): void {
      rowStateProvider.clear(flag)
    },
  }
}
