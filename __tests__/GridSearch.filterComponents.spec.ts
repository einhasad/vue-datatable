import { afterEach, describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, markRaw, reactive, ref, type PropType } from 'vue'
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

const RangeFilter = markRaw(defineComponent({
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
}))

const FancyText = markRaw(defineComponent({
  name: 'FancyText',
  props: filterProps,
  setup(props: FilterComponentProps) {
    return () => h('input', { class: 'fancy-text', 'aria-label': `Filter by ${props.filter.name}` })
  },
}))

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

  it('renders the text input for a type that is neither registered nor built in', async () => {
    const stateProvider = new InMemoryStateProvider()

    const wrapper = mount(GridSearch, { props: { columns: rangeColumns(), stateProvider } })

    const inputs = wrapper.findAll('td.grid-search-cell > .grid-search-input-wrap > input.grid-search-input')
    expect(inputs.map(input => input.attributes('aria-label'))).toEqual(['Filter by Id', 'Filter by Name', 'Filter by Status'])

    await inputs[0].setValue('7')

    expect(stateProvider.getAllFilters()).toEqual({ id: '7' })
    expect(wrapper.emitted('filterChange')).toHaveLength(1)
  })

  it('renders the text input for a filter without a type', async () => {
    const stateProvider = new InMemoryStateProvider()
    stateProvider.setFilter('name', 'Alice')
    const columns: Column<TestItem>[] = [{ key: 'name', label: 'Name', filter: { name: 'name' } }]

    const wrapper = mount(GridSearch, { props: { columns, stateProvider } })

    const input = wrapper.find('td.grid-search-cell input.grid-search-input')
    expect(input.attributes('aria-label')).toBe('Filter by Name')
    expect((input.element as HTMLInputElement).value).toBe('Alice')

    await input.setValue('Bob')

    expect(stateProvider.getFilter('name')).toBe('Bob')
  })

  it('renders the component registered as text for a filter without a type and for an unknown type', () => {
    const stateProvider = new InMemoryStateProvider()
    const columns: Column<TestItem>[] = [
      { key: 'id', filter: { name: 'id' } },
      { key: 'name', filter: { name: 'name', type: 'weekPicker' } },
    ]

    const wrapper = mount(GridSearch, { props: { columns, stateProvider, filterComponents: { text: FancyText } } })

    expect(wrapper.findAll('input.fancy-text').map(input => input.attributes('aria-label')))
      .toEqual(['Filter by id', 'Filter by name'])
    expect(wrapper.find('input.grid-search-input').exists()).toBe(false)
  })

  it('does not take an inherited object member for a registered component', () => {
    const stateProvider = new InMemoryStateProvider()
    const columns: Column<TestItem>[] = [{ key: 'name', filter: { name: 'name', type: 'constructor' } }]

    const wrapper = mount(GridSearch, { props: { columns, stateProvider, filterComponents: { range: RangeFilter } } })

    const cell = wrapper.find('td.grid-search-cell')
    expect(cell.element.children).toHaveLength(1)
    expect(cell.find('input.grid-search-input').exists()).toBe(true)
  })

  it('lets a registered component replace the built-in text input', () => {
    const stateProvider = new InMemoryStateProvider()

    const wrapper = mount(GridSearch, {
      props: { columns: rangeColumns().slice(2), stateProvider, filterComponents: { text: FancyText } },
    })

    expect(wrapper.find('input.fancy-text').attributes('aria-label')).toBe('Filter by status')
    expect(wrapper.find('input.grid-search-input').exists()).toBe(false)
  })

  it('keeps a cell without a control when a component that renders nothing is registered for the type', () => {
    const stateProvider = new InMemoryStateProvider()
    const columns: Column<TestItem>[] = [{ key: 'name', filter: { name: 'name', type: 'panelOnly' } }]

    const wrapper = mount(GridSearch, { props: { columns, stateProvider, filterComponents: { panelOnly: () => null } } })

    expect(wrapper.find('td.grid-search-cell').element.children).toHaveLength(0)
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

  it('renders components marked raw without a Vue warning, also from a reactive registry', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const filterComponents = reactive({ range: RangeFilter, text: FancyText })

    const wrapper = mount(GridSearch, { props: { columns: rangeColumns(), stateProvider: new InMemoryStateProvider(), filterComponents } })

    expect(wrapper.findAll('.range-filter')).toHaveLength(2)
    expect(wrapper.findAll('.fancy-text')).toHaveLength(1)
    expect(warn.mock.calls.map(call => String(call[0]))).toEqual([])
    warn.mockRestore()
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

describe('GridSearch unknown filter type dev warning', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
    vi.resetModules()
  })

  async function mountFresh(columns: Column<TestItem>[], filterComponents?: FilterComponents): Promise<void> {
    const { default: FreshGridSearch } = await import('../src/GridSearch.vue')
    mount(FreshGridSearch, { props: { columns, stateProvider: new InMemoryStateProvider(), filterComponents } })
  }

  function gridWarnings(): string[] {
    return vi.mocked(console.warn).mock.calls.map(call => String(call[0])).filter(message => message.startsWith('[grid]'))
  }

  const weekColumns: Column<TestItem>[] = [
    { key: 'id', filter: { name: 'createdWeek', type: 'weekPicker' } },
    { key: 'name', filter: { name: 'closedWeek', type: 'weekPicker' } },
    { key: 'status', filter: { name: 'status', type: 'traffic' } },
  ]

  it('warns once per unknown type outside production and names the type', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.resetModules()
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    await mountFresh(weekColumns)
    await mountFresh(weekColumns)

    expect(gridWarnings()).toEqual([
      '[grid] No filter component is registered for filter type "weekPicker". The filter row shows the text input for it. Register a component under that type in filterComponents.',
      '[grid] No filter component is registered for filter type "traffic". The filter row shows the text input for it. Register a component under that type in filterComponents.',
    ])
  })

  it('stays silent when NODE_ENV is production', async () => {
    vi.stubEnv('NODE_ENV', 'production')
    vi.resetModules()
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)

    await mountFresh(weekColumns)

    expect(gridWarnings()).toEqual([])
  })

  it('stays silent for filters without a type, built-in types and registered types', async () => {
    vi.stubEnv('NODE_ENV', 'development')
    vi.resetModules()
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const columns: Column<TestItem>[] = [
      { key: 'id', filter: { name: 'id' } },
      { key: 'name', filter: { name: 'name', type: 'text' } },
      { key: 'status', filter: { name: 'status', type: 'select', options: [] } },
      { label: 'Range', filter: { name: 'range', type: 'range' } },
    ]

    await mountFresh(columns, { range: RangeFilter })

    expect(gridWarnings()).toEqual([])
  })
})
