import { describe, it, expect, beforeEach } from 'vitest'
import { nextTick } from 'vue'
import { InMemoryStateProvider } from '../../src/state/InMemoryStateProvider'
import { useFilterField } from '../../src/composables/useFilterField'

describe('useFilterField', () => {
  let stateProvider: InMemoryStateProvider

  beforeEach(() => {
    stateProvider = new InMemoryStateProvider()
  })

  it('reads the initial value from the state provider', () => {
    stateProvider.setFilter('name', 'alice')
    const field = useFilterField({ stateProvider, filterName: 'name' })
    expect(field.currentValue.value).toBe('alice')
  })

  it('writes the default value to the state provider when it has none', () => {
    const field = useFilterField({ stateProvider, filterName: 'role', defaultValue: 'admin' })
    expect(field.currentValue.value).toBe('admin')
    expect(stateProvider.getFilter('role')).toBe('admin')
  })

  it('follows external state changes', async () => {
    const field = useFilterField({ stateProvider, filterName: 'name' })
    stateProvider.setFilter('name', 'bob')
    await nextTick()
    expect(field.currentValue.value).toBe('bob')
  })

  it('setFilter and clearFilter write through immediately', () => {
    const field = useFilterField({ stateProvider, filterName: 'name' })
    field.setFilter('carol')
    expect(stateProvider.getFilter('name')).toBe('carol')
    field.clearFilter()
    expect(stateProvider.getFilter('name')).toBeNull()
    expect(field.currentValue.value).toBe('')
  })

  describe('lazy (default)', () => {
    it('keeps localValue edits local until commit()', () => {
      const field = useFilterField({ stateProvider, filterName: 'name' })
      field.localValue.value = 'dave'
      expect(stateProvider.getFilter('name')).toBeNull()
      field.commit()
      expect(stateProvider.getFilter('name')).toBe('dave')
    })

    it('behaves the same with lazy: true', () => {
      const field = useFilterField({ stateProvider, filterName: 'name', lazy: true })
      field.localValue.value = 'dave'
      expect(stateProvider.getFilter('name')).toBeNull()
    })

    it('commit() of a blank value clears the filter', () => {
      stateProvider.setFilter('name', 'erin')
      const field = useFilterField({ stateProvider, filterName: 'name' })
      field.localValue.value = '   '
      field.commit()
      expect(stateProvider.getFilter('name')).toBeNull()
    })
  })

  describe('single value with a multi-value state', () => {
    it('reads the first value of an array filter', () => {
      stateProvider.setFilter('status', ['active', 'pending'])
      const field = useFilterField({ stateProvider, filterName: 'status' })
      expect(field.currentValue.value).toBe('active')
    })
  })

  describe('multiple: true', () => {
    it('reads an array filter as an array', () => {
      stateProvider.setFilter('status', ['active', 'pending'])
      const field = useFilterField({ stateProvider, filterName: 'status', multiple: true })
      expect(field.currentValue.value).toEqual(['active', 'pending'])
    })

    it('reads a single stored value as a one-value array and no value as an empty array', () => {
      stateProvider.setFilter('status', 'active')
      expect(useFilterField({ stateProvider, filterName: 'status', multiple: true }).currentValue.value).toEqual(['active'])
      expect(useFilterField({ stateProvider, filterName: 'other', multiple: true }).currentValue.value).toEqual([])
    })

    it('setFilter writes every value and clearFilter removes them', () => {
      const field = useFilterField({ stateProvider, filterName: 'status', multiple: true })

      field.setFilter(['active', 'pending'])
      expect(stateProvider.getFilter('status')).toEqual(['active', 'pending'])
      expect(field.currentValue.value).toEqual(['active', 'pending'])

      field.clearFilter()
      expect(stateProvider.getFilter('status')).toBeNull()
      expect(field.currentValue.value).toEqual([])
    })

    it('writes the default values when the state provider has none', () => {
      const field = useFilterField({ stateProvider, filterName: 'status', multiple: true, defaultValue: ['active', 'pending'] })
      expect(field.currentValue.value).toEqual(['active', 'pending'])
      expect(stateProvider.getFilter('status')).toEqual(['active', 'pending'])
    })

    it('keeps localValue edits local until commit() and clears on an empty selection', () => {
      const field = useFilterField({ stateProvider, filterName: 'status', multiple: true })

      field.localValue.value = ['active', 'pending']
      expect(stateProvider.getFilter('status')).toBeNull()
      field.commit()
      expect(stateProvider.getFilter('status')).toEqual(['active', 'pending'])

      field.localValue.value = []
      field.commit()
      expect(stateProvider.getFilter('status')).toBeNull()
    })

    it('commits every localValue edit with lazy: false', () => {
      const field = useFilterField({ stateProvider, filterName: 'status', multiple: true, lazy: false })
      field.localValue.value = ['active', 'pending']
      expect(stateProvider.getFilter('status')).toEqual(['active', 'pending'])
    })

    it('follows external state changes', async () => {
      const field = useFilterField({ stateProvider, filterName: 'status', multiple: true })
      stateProvider.setFilter('status', ['a', 'b'])
      await nextTick()
      expect(field.currentValue.value).toEqual(['a', 'b'])
    })
  })

  describe('lazy: false', () => {
    it('commits every localValue edit to the state provider', () => {
      const field = useFilterField({ stateProvider, filterName: 'name', lazy: false })
      field.localValue.value = 'frank'
      expect(stateProvider.getFilter('name')).toBe('frank')
      expect(field.currentValue.value).toBe('frank')
    })

    it('clears the filter when localValue is set to a blank value', () => {
      stateProvider.setFilter('name', 'grace')
      const field = useFilterField({ stateProvider, filterName: 'name', lazy: false })
      field.localValue.value = ''
      expect(stateProvider.getFilter('name')).toBeNull()
    })
  })
})
