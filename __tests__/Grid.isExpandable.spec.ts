import { describe, it, expect, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { h } from 'vue'
import { Grid, GridTable, ArrayDataProvider, InMemoryRowStateProvider } from '../src/index'
import type { Column, RowContext } from '../src/index'
import ChevronIndent from '../src/ChevronIndent.vue'

interface Node {
  id: string
  name: string
  leaf?: boolean
  children?: Node[]
}

const columns: Column<Node>[] = [{ key: 'name', label: 'Name', expandToggle: true }]

function nameCell(wrapper: ReturnType<typeof mount>, rowKey: string): ReturnType<ReturnType<typeof mount>['find']> {
  return wrapper.find(`tr.grid-row[data-row-key="${rowKey}"] td`)
}

describe('Grid isExpandable', () => {
  let rowState: InMemoryRowStateProvider

  beforeEach(() => {
    rowState = new InMemoryRowStateProvider()
  })

  function mountGrid(items: Node[], extra: Record<string, unknown> = {}, slots: Record<string, unknown> = {}): ReturnType<typeof mount> {
    return mount(Grid<Node>, {
      props: {
        dataProvider: new ArrayDataProvider<Node>({ items }),
        columns,
        rowStateProvider: rowState,
        rowKey: (item: Node) => item.id,
        ...extra,
      },
      slots,
    }) as ReturnType<typeof mount>
  }

  it('every row has a chevron and no spacer when the prop is not set', async () => {
    const wrapper = mountGrid([{ id: 'a', name: 'A' }, { id: 'b', name: 'B', leaf: true }])
    await flushPromises()

    expect(wrapper.findAll('[data-qa="grid-chevron"]')).toHaveLength(2)
    expect(wrapper.find('.grid-chevron-spacer').exists()).toBe(false)
  })

  it('a rejected row gets a hidden spacer instead of the chevron, so the labels stay aligned', async () => {
    const wrapper = mountGrid(
      [{ id: 'a', name: 'A' }, { id: 'b', name: 'B', leaf: true }],
      { isExpandable: (item: Node) => !item.leaf },
    )
    await flushPromises()

    expect(nameCell(wrapper, 'a').find('[data-qa="grid-chevron"]').exists()).toBe(true)
    expect(nameCell(wrapper, 'b').find('[data-qa="grid-chevron"]').exists()).toBe(false)
    const spacer = nameCell(wrapper, 'b').find('.grid-chevron-spacer')
    expect(spacer.attributes('aria-hidden')).toBe('true')
    expect(spacer.element.tagName).toBe('SPAN')
    expect(nameCell(wrapper, 'a').find('.grid-chevron-spacer').exists()).toBe(false)
  })

  it('passes the depth of the row to the predicate and indents the spacer like a chevron', async () => {
    rowState.set('a', 'expanded', true)
    const seen: Array<[string, number]> = []
    const wrapper = mountGrid(
      [{ id: 'a', name: 'A', children: [{ id: 'a-1', name: 'A1' }] }],
      {
        isExpandable: (item: Node, depth: number) => {
          seen.push([item.id, depth])
          return depth === 0
        },
      },
    )
    await flushPromises()

    expect(seen).toContainEqual(['a', 0])
    expect(seen).toContainEqual(['a-1', 1])
    expect(nameCell(wrapper, 'a').find('[data-qa="grid-chevron"]').exists()).toBe(true)
    expect(nameCell(wrapper, 'a/a-1').find('.grid-chevron-spacer').exists()).toBe(true)
    const spacer = wrapper.findAllComponents(ChevronIndent)[1]
    expect(spacer.props()).toMatchObject({ depth: 1, expandable: false })
  })

  it('reports isExpandable to cell components and makes toggle a no-op for a rejected row', async () => {
    const contexts = new Map<string, RowContext>()
    const wrapper = mountGrid(
      [{ id: 'a', name: 'A' }, { id: 'b', name: 'B', leaf: true }],
      {
        isExpandable: (item: Node) => !item.leaf,
        columns: [{
          key: 'name',
          label: 'Name',
          component: (item: Node, _index: number, context?: RowContext) => {
            if (context) contexts.set(item.id, context)
            return { is: 'span', content: item.name }
          },
        }] satisfies Column<Node>[],
      },
    )
    await flushPromises()

    expect(contexts.get('a')?.isExpandable).toBe(true)
    expect(contexts.get('b')?.isExpandable).toBe(false)

    contexts.get('b')?.toggle()
    await flushPromises()

    expect(rowState.get('b', 'expanded')).not.toBe(true)
    expect(wrapper.emitted('expand')).toBeUndefined()
  })

  it('treats a rejected row as collapsed even when its expanded flag is set', async () => {
    rowState.set('b', 'expanded', true)
    const wrapper = mountGrid(
      [{ id: 'b', name: 'B', leaf: true, children: [{ id: 'b-1', name: 'B1' }] }],
      { isExpandable: (item: Node) => !item.leaf },
      { expandedRow: () => h('div', { class: 'panel' }, 'panel') },
    )
    await flushPromises()

    expect(wrapper.findAll('tr.grid-row')).toHaveLength(1)
    expect(wrapper.find('.grid-expanded-row').exists()).toBe(false)
    expect(wrapper.emitted('expand')).toBeUndefined()
  })

  it('still expands an accepted row', async () => {
    const wrapper = mountGrid(
      [{ id: 'a', name: 'A', children: [{ id: 'a-1', name: 'A1' }] }],
      { isExpandable: (item: Node) => !item.leaf },
    )
    await flushPromises()

    await wrapper.get('[data-qa="grid-chevron"]').trigger('click')
    await flushPromises()

    expect(wrapper.findAll('tr.grid-row')).toHaveLength(2)
    expect(wrapper.emitted('expand')).toHaveLength(1)
  })
})

describe('GridTable isExpandable', () => {
  it('shows chevrons for a standalone table without resolveChildren when the predicate accepts the row', () => {
    const wrapper = mount(GridTable, {
      props: {
        columns,
        items: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B', leaf: true }],
        isExpandable: (item: Node) => !item.leaf,
      },
    })

    expect(wrapper.findAll('[data-qa="grid-chevron"]')).toHaveLength(1)
    expect(wrapper.findAll('.grid-chevron-spacer')).toHaveLength(1)
  })

  it('renders neither chevron nor spacer for a flat standalone table', () => {
    const wrapper = mount(GridTable, { props: { columns, items: [{ id: 'a', name: 'A' }] } })

    expect(wrapper.find('[data-qa="grid-chevron"]').exists()).toBe(false)
    expect(wrapper.find('.grid-chevron-spacer').exists()).toBe(false)
  })
})
