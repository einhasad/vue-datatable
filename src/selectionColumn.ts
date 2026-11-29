import { defineComponent, h, type PropType } from 'vue'
import type { Column } from './types'
import type { UseRowSelectionReturn } from './composables/useRowSelection'

export interface SelectionColumnOptions<T> {
  key?: string
  headerLabel?: string
  rowLabel?: (item: T) => string
}

type PageSelection = Pick<UseRowSelectionReturn<unknown>, 'allOnPageSelected' | 'someOnPageSelected' | 'togglePage'>

function isChecked(event: Event): boolean {
  return (event.target as HTMLInputElement).checked
}

function keepRowClickOut(event: Event): void {
  event.stopPropagation()
}

const SelectPageCheckbox = defineComponent({
  name: 'GridSelectPageCheckbox',
  props: {
    selection: { type: Object as PropType<PageSelection>, required: true },
    label: { type: String, required: true },
  },
  setup(props: { selection: PageSelection; label: string }) {
    return () => h('input', {
      type: 'checkbox',
      class: 'grid-select-checkbox',
      'data-qa': 'grid-select-all',
      'aria-label': props.label,
      checked: props.selection.allOnPageSelected.value,
      indeterminate: props.selection.someOnPageSelected.value,
      onChange: (event: Event) => { props.selection.togglePage(isChecked(event)) },
    })
  },
})

export function selectionColumn<T>(selection: UseRowSelectionReturn<T>, options: SelectionColumnOptions<T> = {}): Column<T> {
  const rowLabel = options.rowLabel ?? ((item: T): string => `Select row ${selection.rowKeyOf(item) ?? ''}`.trim())

  return {
    key: options.key ?? 'select',
    label: '',
    labelComponent: {
      is: SelectPageCheckbox,
      props: { selection, label: options.headerLabel ?? 'Select all rows on this page' },
    },
    component: (item: T) => ({
      is: 'input',
      props: {
        type: 'checkbox',
        class: 'grid-select-checkbox',
        'data-qa': 'grid-select-row',
        'aria-label': rowLabel(item),
        checked: selection.isSelected(item),
      },
      events: {
        click: keepRowClickOut,
        change: (event: Event) => { selection.toggle(item, isChecked(event)) },
      },
    }),
  }
}
