import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, h, ref, type Ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { useScrollAnchor, type UseScrollAnchorReturn } from '../../src/composables/useScrollAnchor'
import { useInfiniteScroll } from '../../src/composables/useInfiniteScroll'
import { CallbackDataProvider } from '../../src/providers/CallbackDataProvider'
import { Grid } from '../../src/index'
import type { Column, OffsetPaginationState } from '../../src/types'

const BOX_TOP = 100

function rect(top: number, height: number): DOMRect {
  return { top, bottom: top + height, height, left: 0, right: 100, width: 100, x: 0, y: top, toJSON: () => ({}) } as DOMRect
}

function heightOf(row: HTMLElement): number {
  return Number(row.dataset.height ?? 20)
}

function installLayout(): void {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    const box = this.closest<HTMLElement>('.box')
    if (this.classList.contains('box') || !box) return rect(BOX_TOP, 200)
    let top = BOX_TOP - box.scrollTop
    for (const row of box.querySelectorAll<HTMLElement>('[data-row-key]')) {
      if (row === this) return rect(top, heightOf(row))
      top += heightOf(row)
    }
    return rect(top, 0)
  })
}

function topOfRow(box: Element, key: string): number {
  return box.querySelector(`[data-row-key="${key}"]`)!.getBoundingClientRect().top - BOX_TOP
}

interface Item {
  id: number
  height: number
}

function items(from: number, to: number): Item[] {
  return Array.from({ length: to - from + 1 }, (_, index) => ({ id: from + index, height: (from + index) % 2 === 0 ? 50 : 20 }))
}

function mountList(list: Ref<Item[]>, loading: Ref<boolean> = ref(false)) {
  let anchor!: UseScrollAnchorReturn
  const List = defineComponent({
    setup() {
      const box = ref<HTMLElement | null>(null)
      anchor = useScrollAnchor(box, { rows: list, resetOn: loading })
      return () => h('div', { ref: box, class: 'box' }, list.value.map(item =>
        h('div', { key: item.id, 'data-row-key': String(item.id), 'data-height': String(item.height) }, `Row ${item.id}`)
      ))
    }
  })
  const wrapper = mount(List, { attachTo: document.body })
  return { wrapper, box: wrapper.find('.box').element as HTMLElement, anchor: () => anchor }
}

describe('useScrollAnchor', () => {
  beforeEach(installLayout)

  afterEach(() => {
    vi.restoreAllMocks()
    document.body.innerHTML = ''
  })

  it('keeps the first visible row at its offset when rows of different heights leave from the top', async () => {
    const list = ref(items(1, 10))
    const { box } = mountList(list)
    box.scrollTop = 150
    expect(topOfRow(box, '5')).toBe(-10)

    list.value = items(4, 10)
    await flushPromises()

    expect(topOfRow(box, '5')).toBe(-10)
    expect(box.scrollTop).toBe(60)
  })

  it('keeps the first visible row at its offset when rows come back at the top', async () => {
    const list = ref(items(4, 12))
    const { box } = mountList(list)
    box.scrollTop = 30
    const before = topOfRow(box, '5')

    list.value = items(1, 12)
    await flushPromises()

    expect(topOfRow(box, '5')).toBe(before)
  })

  it('does not move the box when the change is below the rows in view', async () => {
    const list = ref(items(1, 10))
    const { box } = mountList(list)
    box.scrollTop = 40

    list.value = items(1, 20)
    await flushPromises()

    expect(box.scrollTop).toBe(40)
  })

  it('scrolls to the top when resetOn turns true and leaves the next change unanchored', async () => {
    const list = ref(items(1, 10))
    const loading = ref(false)
    const { box } = mountList(list, loading)
    box.scrollTop = 150

    loading.value = true
    await flushPromises()
    expect(box.scrollTop).toBe(0)

    list.value = items(3, 12)
    loading.value = false
    await flushPromises()

    expect(box.scrollTop).toBe(0)
  })

  it('capture and restore work on their own, and restore reports a row that is gone', async () => {
    const list = ref(items(1, 10))
    const { box, anchor } = mountList(list)
    box.scrollTop = 25

    const captured = anchor().capture()
    expect(captured).toEqual({ rowKey: '2', offset: -5 })

    box.scrollTop = 0
    expect(anchor().restore(captured)).toBe(true)
    expect(box.scrollTop).toBe(25)
    expect(anchor().restore({ rowKey: '99', offset: 0 })).toBe(false)
    expect(anchor().restore(null)).toBe(false)
  })

  it('returns null and false without a box, so it is safe before mount and during SSR', () => {
    const anchor = useScrollAnchor(() => null)

    expect(anchor.capture()).toBeNull()
    expect(anchor.restore({ rowKey: '1', offset: 0 })).toBe(false)
    expect(() => anchor.scrollToTop()).not.toThrow()
  })

  it('keeps a Grid row in place when bufferSize trims the top of a useInfiniteScroll list', async () => {
    interface Row { id: number }
    const columns: Column<Row>[] = [{ key: 'id', label: 'ID' }]
    const all = Array.from({ length: 100 }, (_, index) => ({ id: index + 1 }))
    const provider = new CallbackDataProvider<Row>({
      loadFn: (_options, _keyset, offset: OffsetPaginationState | null) => {
        const page = offset?.page ?? 1
        return Promise.resolve({ items: all.slice((page - 1) * 10, page * 10), pagination: { totalItems: 100 } })
      },
      offsetPaginationFn: () => {}
    })
    const scroll = useInfiniteScroll(provider, { mode: 'offset', pageSize: 10, bufferSize: 20 })
    const Page = defineComponent({
      setup() {
        const box = ref<HTMLElement | null>(null)
        useScrollAnchor(box, { rows: scroll.items, resetOn: scroll.loading })
        return () => h('div', { ref: box, class: 'box' }, [h(Grid as never, { dataProvider: scroll.dataProvider, columns })])
      }
    })
    const wrapper = mount(Page, { attachTo: document.body })
    const box = wrapper.find('.box').element as HTMLElement
    await flushPromises()
    await scroll.loadMore()
    await flushPromises()
    box.scrollTop = 310
    expect(topOfRow(box, '16')).toBe(-10)

    await scroll.loadMore()
    await flushPromises()

    expect(wrapper.findAll('tbody tr.grid-row')[0].attributes('data-row-key')).toBe('11')
    expect(topOfRow(box, '16')).toBe(-10)
    expect(box.scrollTop).toBe(110)
  })
})
