<template>
  <Grid
    :data-provider="provider"
    :columns="columns"
    :filter-components="filterComponents"
  />
</template>

<script setup lang="ts">
import { defineComponent, h, type PropType } from 'vue'
import {
  Grid,
  ArrayDataProvider,
  useFilterField,
  type Column,
  type Filter,
  type FilterComponentProps,
  type FilterComponents,
  type StateProvider
} from '@einhasad-vue/datatable-vue'

interface Ticket {
  id: number
  title: string
  status: string
}

const tickets: Ticket[] = [
  { id: 1, title: 'Login page is slow', status: 'Open' },
  { id: 2, title: 'Export misses a column', status: 'In progress' },
  { id: 3, title: 'Typo in the invoice footer', status: 'Closed' },
  { id: 4, title: 'Search ignores accents', status: 'Open' },
  { id: 5, title: 'Avatar upload fails', status: 'In progress' },
  { id: 6, title: 'Dark mode contrast', status: 'Closed' }
]

const CheckboxFilter = defineComponent({
  name: 'CheckboxFilter',
  props: {
    filter: { type: Object as PropType<Filter>, required: true },
    stateProvider: { type: Object as PropType<StateProvider>, required: true }
  },
  setup(props: FilterComponentProps) {
    const { currentValue, setFilter } = useFilterField({
      stateProvider: props.stateProvider,
      filterName: () => props.filter.name,
      multiple: true
    })

    function toggle(option: string, checked: boolean): void {
      setFilter(checked ? [...currentValue.value, option] : currentValue.value.filter(value => value !== option))
    }

    return () => h(
      'div',
      { role: 'group', 'aria-label': `Filter by ${props.filter.name}`, class: 'filter-checks' },
      (props.filter.options as string[]).map(option => h('label', { key: option, class: 'filter-checks__option' }, [
        h('input', {
          type: 'checkbox',
          checked: currentValue.value.includes(option),
          onChange: (event: Event) => toggle(option, (event.target as HTMLInputElement).checked)
        }),
        h('span', option)
      ]))
    )
  }
})

const filterComponents: FilterComponents = { checkboxes: CheckboxFilter }

const provider = new ArrayDataProvider<Ticket>({ items: tickets })

const columns: Column<Ticket>[] = [
  { key: 'id', label: 'ID' },
  { key: 'title', label: 'Title', filter: { name: 'title', type: 'text' } },
  {
    key: 'status',
    label: 'Status',
    filter: { name: 'status', type: 'checkboxes', options: ['Open', 'In progress', 'Closed'] }
  }
]
</script>

<style scoped>
:deep(.filter-checks) {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 0.75rem;
  font-weight: 400;
}

:deep(.filter-checks__option) {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  min-height: 24px;
  cursor: pointer;
}
</style>
