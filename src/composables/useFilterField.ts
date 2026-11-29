import { ref, watch, computed, toValue, type MaybeRefOrGetter, type Ref, type WritableComputedRef } from 'vue'
import type { FilterValue, StateProvider } from '../state/StateProvider'
import { firstFilterValue } from '../state/stateCore'

interface FilterFieldOptions {
  stateProvider: StateProvider
  filterName: MaybeRefOrGetter<string>
  /** true (default): localValue edits reach stateProvider only on commit() (blur/enter). false: every localValue edit is committed. */
  lazy?: boolean
}

export interface UseFilterFieldOptions extends FilterFieldOptions {
  defaultValue?: string
  multiple?: false
}

export interface UseMultipleFilterFieldOptions extends FilterFieldOptions {
  defaultValue?: string[]
  multiple: true
}

interface FilterField<V extends FilterValue> {
  currentValue: Ref<V>
  localValue: WritableComputedRef<V>
  setFilter: (value: V) => void
  clearFilter: () => void
  commit: () => void
}

export interface UseFilterFieldReturn {
  currentValue: ReturnType<typeof ref<string>>
  localValue: ReturnType<typeof computed<string>>
  setFilter: (value: string) => void
  clearFilter: () => void
  commit: () => void
}

export type UseMultipleFilterFieldReturn = FilterField<string[]>

interface ValueShape<V extends FilterValue> {
  empty: () => V
  read: (stored: FilterValue | null) => V
  isBlank: (value: V) => boolean
}

const singleValue: ValueShape<string> = {
  empty: () => '',
  read: stored => firstFilterValue(stored),
  isBlank: value => !value.trim(),
}

const multipleValues: ValueShape<string[]> = {
  empty: () => [],
  read: stored => (Array.isArray(stored) ? stored : stored ? [stored] : []),
  isBlank: value => value.every(entry => !entry.trim()),
}

function createFilterField<V extends FilterValue>(
  options: FilterFieldOptions & { defaultValue?: V },
  shape: ValueShape<V>,
): FilterField<V> {
  const { stateProvider, defaultValue, lazy = true } = options
  const filterName = (): string => toValue(options.filterName)
  const stored = stateProvider.getFilter(filterName())
  const initialDefault = stored === null && defaultValue?.length ? defaultValue : null

  const currentValue = ref(initialDefault ?? shape.read(stored)) as Ref<V>

  if (initialDefault !== null) {
    stateProvider.setFilter(filterName(), initialDefault)
  }

  watch(
    () => ({ name: filterName(), stored: stateProvider.getFilter(filterName()) }),
    (current) => {
      currentValue.value = shape.read(current.stored)
    }
  )

  function setFilter(value: V): void {
    currentValue.value = value
    stateProvider.setFilter(filterName(), value)
  }

  function clearFilter(): void {
    currentValue.value = shape.empty()
    stateProvider.clearFilter(filterName())
  }

  const localValue = computed({
    get: () => currentValue.value,
    set: (value: V) => {
      currentValue.value = value
      if (!lazy) commit()
    }
  })

  function commit(): void {
    if (shape.isBlank(currentValue.value)) {
      stateProvider.clearFilter(filterName())
    } else {
      stateProvider.setFilter(filterName(), currentValue.value)
    }
  }

  return { currentValue, localValue, setFilter, clearFilter, commit }
}

export function useFilterField(options: UseMultipleFilterFieldOptions): UseMultipleFilterFieldReturn
export function useFilterField(options: UseFilterFieldOptions): UseFilterFieldReturn
export function useFilterField(
  options: UseFilterFieldOptions | UseMultipleFilterFieldOptions,
): UseFilterFieldReturn | UseMultipleFilterFieldReturn {
  return options.multiple
    ? createFilterField(options, multipleValues)
    : createFilterField(options, singleValue) as UseFilterFieldReturn
}
