import { describe, it, expect } from 'vitest'
import { mount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { flushPromises } from '@vue/test-utils'
import Grid from '../src/Grid.vue'
import ResetButton from '../src/ResetButton.vue'
import { provideGridDataProvider, useGridDataProvider } from '../src/dataProvider'
import { provideGridState, useGridState } from '../src/gridState'
import { InMemoryStateProvider } from '../src/state/InMemoryStateProvider'
import { ArrayDataProvider } from '../src/providers/ArrayDataProvider'

describe('provide/inject helpers', () => {
  describe('dataProvider provide/inject', () => {
    it('provides and injects DataProvider', () => {
      const provider = new ArrayDataProvider({ items: [{ id: 1 }] })
      let injected: typeof provider | undefined

      const Child = defineComponent({
        setup() {
          injected = useGridDataProvider<typeof provider>()
        },
        template: '<div/>'
      })

      const Parent = defineComponent({
        setup() {
          provideGridDataProvider(provider)
        },
        components: { Child },
        template: '<Child/>'
      })

      mount(Parent)
      expect(injected).toBe(provider)
    })

    it('returns undefined when no provider in ancestors', () => {
      let injected: unknown

      const Child = defineComponent({
        setup() {
          injected = useGridDataProvider()
        },
        template: '<div/>'
      })

      mount(Child)
      expect(injected).toBeUndefined()
    })
  })

  describe('gridState provide/inject', () => {
    it('provides and injects StateProvider', () => {
      const sp = new InMemoryStateProvider()
      let injected: typeof sp | undefined

      const Child = defineComponent({
        setup() {
          injected = useGridState()
        },
        template: '<div/>'
      })

      const Parent = defineComponent({
        setup() {
          provideGridState(sp)
        },
        components: { Child },
        template: '<Child/>'
      })

      mount(Parent)
      expect(injected).toBe(sp)
    })

    it('returns undefined when no provider in ancestors', () => {
      let injected: unknown

      const Child = defineComponent({
        setup() {
          injected = useGridState()
        },
        template: '<div/>'
      })

      mount(Child)
      expect(injected).toBeUndefined()
    })

    it('handles undefined state provider', () => {
      let injected: unknown

      const Child = defineComponent({
        setup() {
          injected = useGridState()
        },
        template: '<div/>'
      })

      const Parent = defineComponent({
        setup() {
          provideGridState(undefined)
        },
        components: { Child },
        template: '<Child/>'
      })

      mount(Parent)
      expect(injected).toBeUndefined()
    })
  })

  describe('required variants', () => {
    it('useGridDataProvider({ required: true }) returns the provider of the surrounding Grid', () => {
      const provider = new ArrayDataProvider<{ id: number }>({ items: [{ id: 1 }] })
      let injected: unknown

      const Probe = defineComponent({
        setup() {
          injected = useGridDataProvider<{ id: number }>({ required: true })
          return () => h('span')
        },
      })
      mount(Grid as any, { props: { dataProvider: provider, columns: [] }, slots: { toolbar: () => h(Probe) } })

      expect(injected).toBe(provider)
    })

    it('useGridState({ required: true }) returns the state provider of the surrounding Grid', () => {
      const sp = new InMemoryStateProvider()
      const provider = new ArrayDataProvider<{ id: number }>({ items: [], stateProvider: sp })
      let injected: unknown

      const Probe = defineComponent({
        setup() {
          injected = useGridState({ required: true })
          return () => h('span')
        },
      })
      mount(Grid as any, { props: { dataProvider: provider, columns: [] }, slots: { toolbar: () => h(Probe) } })

      expect(injected).toBe(sp)
    })

    it('useGridDataProvider({ required: true }) throws outside a Grid', () => {
      const Child = defineComponent({
        setup() {
          useGridDataProvider({ required: true })
          return () => h('span')
        },
      })

      expect(() => mount(Child)).toThrow('useGridDataProvider({ required: true }) found no data provider: call it inside a <Grid> or below provideGridDataProvider()')
    })

    it('useGridState({ required: true }) throws outside a Grid', () => {
      const Child = defineComponent({
        setup() {
          useGridState({ required: true })
          return () => h('span')
        },
      })

      expect(() => mount(Child)).toThrow('useGridState({ required: true }) found no state provider: call it inside a <Grid> or below provideGridState()')
    })

    it('required: false keeps the undefined result', () => {
      let state: unknown = 'unset'
      let data: unknown = 'unset'
      const Child = defineComponent({
        setup() {
          state = useGridState({ required: false })
          data = useGridDataProvider({ required: false })
          return () => h('span')
        },
      })

      mount(Child)

      expect(state).toBeUndefined()
      expect(data).toBeUndefined()
    })

    it('a provider that returns null at runtime still renders, without a state provider', async () => {
      const provider = new ArrayDataProvider<{ id: number }>({ items: [{ id: 1 }] })
      Object.assign(provider, { getStateProvider: () => null })
      let injected: unknown = 'unset'
      const Probe = defineComponent({
        setup() {
          injected = useGridState()
          return () => h('span')
        },
      })

      const wrapper = mount(Grid as any, {
        props: { dataProvider: provider, columns: [{ key: 'id', label: 'ID' }] },
        slots: { toolbar: () => h(Probe) },
      })
      await flushPromises()

      expect(injected).toBeUndefined()
      expect(wrapper.findAll('tr.grid-row')).toHaveLength(1)
    })
  })

  describe('Grid provides its providers', () => {
    interface Row { id: number; name: string }
    const rows: Row[] = [{ id: 1, name: 'Bob' }, { id: 2, name: 'Alice' }, { id: 3, name: 'Carol' }]
    const columns = [
      { key: 'id', label: 'ID', sort: 'id' },
      { key: 'name', label: 'Name', sort: 'name', filter: { name: 'name' } },
    ]

    it('exposes its DataProvider and StateProvider to descendants', () => {
      const sp = new InMemoryStateProvider()
      const provider = new ArrayDataProvider<Row>({ items: rows, stateProvider: sp })
      let injectedProvider: unknown
      let injectedState: unknown

      const Probe = defineComponent({
        setup() {
          injectedProvider = useGridDataProvider()
          injectedState = useGridState()
          return () => h('span')
        },
      })

      mount(Grid as any, {
        props: { dataProvider: provider, columns },
        slots: { toolbar: () => h(Probe) },
      })

      expect(injectedProvider).toBe(provider)
      expect(injectedState).toBe(sp)
    })

    it('ResetButton inside Grid clears filters and sort and reloads', async () => {
      const sp = new InMemoryStateProvider()
      sp.setFilter('name', 'o')
      sp.setSort('name', 'desc')
      const provider = new ArrayDataProvider<Row>({ items: rows, stateProvider: sp })

      const wrapper = mount(Grid as any, {
        props: { dataProvider: provider, columns },
        slots: {
          toolbar: () => h(ResetButton, null, {
            default: ({ reset, hasActiveFilters }: { reset: () => void; hasActiveFilters: boolean }) =>
              h('button', { 'data-qa': 'reset', 'data-active': String(hasActiveFilters), onClick: reset }, 'Reset'),
          }),
        },
      })
      await flushPromises()

      expect(provider.getCurrentItems().map(r => r.id)).toEqual([3, 1])
      expect(wrapper.find('[data-qa="reset"]').attributes('data-active')).toBe('true')

      await wrapper.find('[data-qa="reset"]').trigger('click')
      await flushPromises()

      expect(sp.getAllFilters()).toEqual({})
      expect(sp.getSort()).toBeNull()
      expect(provider.getSort()?.order ?? null).toBeNull()
      expect(provider.getCurrentItems().map(r => r.id)).toEqual([1, 2, 3])
      expect(wrapper.find('[data-qa="reset"]').attributes('data-active')).toBe('false')
    })
  })
})
