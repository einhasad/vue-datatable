import { describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, ref, type PropType } from 'vue'
import GridSearch from '../src/GridSearch.vue'
import GridTable from '../src/GridTable.vue'
import { Grid, CallbackDataProvider, InMemoryStateProvider, useFilterField } from '../src/index'
import type { Column, Filter, FilterComponentProps, FilterComponents, StateProvider } from '../src/index'

interface TestItem {
  id: number
  name: string
  status: string
}

const filterProps = {
  filter: { type: Object as PropType<Filter>, required: true as const },
  stateProvider: { type: Object as PropType<StateProvider>, required: true as const },
}

const RangeFilter = defineComponent({
  name: 'RangeFilter',
  props: filterProps,
  setup(props: FilterComponentProps) {
    const field = useFilterField({ stateProvider: props.stateProvider, filterName: props.filter.name, multiple: true })
    return () => h('button', {
      type: 'button',
      class: 'range-filter',
      'data-filter': props.filter.name,
      'data-unit': String(props.filter.unit),
      onClick: () => field.setFilter(['1', '9']),
    }, field.currentValue.value.join('..'))
  },
})

const FancyText = defineComponent({
  name: 'FancyText',
  props: filterProps,
  setup(props: FilterComponentProps) {
    return () => h('input', { class: 'fancy-text', 'aria-label': `Filter by ${props.filter.name}` })
  },
})

function rangeColumns(showFirst: () => boolean = () => true): Column<TestItem>[] {
  return [
    { label: 'Id', value: item => item.id, showColumn: showFirst, filter: { name: 'id', type: 'range', unit: 'pcs' } },
    { label: 'Name', value: item => item.name, filter: { name: 'name', type: 'range', unit: 'chars' } },
    { label: 'Status', value: item => item.status, filter: { name: 'status', type: 'text' } },
  ]
}

describe('GridSearch filterComponents', () => {
  it('renders the registered component for filter.type with the filter definition and the state provider', async () => {
    const stateProvider = new InMemoryStateProvider()
    const filterComponents: FilterComponents = { range: RangeFilter }

    const wrapper = mount(GridSearch, { props: { columns: rangeColumns(), stateProvider, filterComponents } })

    const ranges = wrapper.findAll('.range-filter')
    expect(ranges.map(range => range.attributes('data-filter'))).toEqual(['id', 'name'])
    expect(ranges.map(range => range.attributes('data-unit'))).toEqual(['pcs', 'chars'])
    expect(wrapper.findAll('input.grid-search-input')).toHaveLength(1)

    await ranges[1].trigger('click')

    expect(stateProvider.getFilter('name')).toEqual(['1', '9'])
    expect(stateProvider.getFilter('id')).toBeNull()
    expect(ranges[1].text()).toBe('1..9')
  })

  it('renders an empty cell for a type that is neither registered nor built in', () => {
    const stateProvider = new InMemoryStateProvider()

    const wrapper = mount(GridSearch, { props: { columns: rangeColumns(), stateProvider } })

    const cells = wrapper.findAll('td.grid-search-cell')
    expect(cells).toHaveLength(3)
    expect(cells[0].element.children).toHaveLength(0)
    expect(cells[1].element.children).toHaveLength(0)
    expect(cells[2].find('input.grid-search-input').exists()).toBe(true)
  })

  it('ignores a filter type that only matches an inherited object member', () => {
    const stateProvider = new InMemoryStateProvider()
    const columns: Column<TestItem>[] = [{ key: 'name', filter: { name: 'name', type: 'constructor' } }]

    const wrapper = mount(GridSearch, { props: { columns, stateProvider, filterComponents: { range: RangeFilter } } })

    expect(wrapper.find('td.grid-search-cell').element.children).toHaveLength(0)
  })

  it('lets a registered component replace the built-in text input', () => {
    const stateProvider = new InMemoryStateProvider()

    const wrapper = mount(GridSearch, {
      props: { columns: rangeColumns(), stateProvider, filterComponents: { text: FancyText } },
    })

    expect(wrapper.find('input.fancy-text').attributes('aria-label')).toBe('Filter by status')
    expect(wrapper.find('input.grid-search-input').exists()).toBe(false)
  })

  it('keeps a component bound to its own filter when a column before it is hidden', async () => {
    const stateProvider = new InMemoryStateProvider()
    const showFirst = ref(true)
    const wrapper = mount(GridSearch, {
      props: { columns: rangeColumns(() => showFirst.value), stateProvider, filterComponents: { range: RangeFilter } },
    })

    showFirst.value = false
    await flushPromises()
    const ranges = wrapper.findAll('.range-filter')
    expect(ranges).toHaveLength(1)
    await ranges[0].trigger('click')

    expect(stateProvider.getFilter('name')).toEqual(['1', '9'])
    expect(stateProvider.getFilter('id')).toBeNull()
  })

  it('does not pass anything but filter and stateProvider, so no stray attributes reach the DOM', () => {
    const stateProvider = new InMemoryStateProvider()

    const wrapper = mount(GridSearch, {
      props: { columns: rangeColumns(), stateProvider, filterComponents: { range: RangeFilter } },
    })

    expect(wrapper.find('.range-filter').element.getAttributeNames().sort())
      .toEqual(['class', 'data-filter', 'data-unit', 'type'])
  })
})

describe('filterComponents through GridTable and Grid', () => {
  it('GridTable hands filterComponents to its default filter row', () => {
    const stateProvider = new InMemoryStateProvider()

    const wrapper = mount(GridTable, {
      props: { columns: rangeColumns(), items: [], stateProvider, filterComponents: { range: RangeFilter } },
    })

    expect(wrapper.findAll('.range-filter')).toHaveLength(2)
  })

  it('Grid renders registered filters and reloads when one changes the state', async () => {
    const stateProvider = new InMemoryStateProvider()
    const loadFn = vi.fn().mockResolvedValue({ items: [] })
    const dataProvider = new CallbackDataProvider<TestItem>({ loadFn, stateProvider })

    const wrapper = mount(Grid<TestItem>, {
      props: { dataProvider, columns: rangeColumns(), filterComponents: { range: RangeFilter } },
    })
    await flushPromises()
    expect(loadFn).toHaveBeenCalledTimes(1)

    await wrapper.findAll('.range-filter')[0].trigger('click')
    await flushPromises()

    expect(loadFn).toHaveBeenCalledTimes(2)
    expect(loadFn.mock.calls[1][0]).toEqual({ sortOrder: null, searchParams: { id: ['1', '9'] } })
  })
})
