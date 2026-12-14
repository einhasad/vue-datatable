import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { defineComponent, h, ref } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import ScrollPagination from '../src/ScrollPagination.vue'
import { nearestScrollableAncestor } from '../src/scrollRoot'
import {
  installIntersectionObserverMock,
  intersectionObserversOf,
  triggerIntersection
} from '../src/testing'

const morePages = { hasMore: () => true }

function element(overflowY?: string): HTMLElement {
  const div = document.createElement('div')
  if (overflowY) div.style.overflowY = overflowY
  return div
}

function nest(...chain: HTMLElement[]): HTMLElement {
  chain.reduce((parent, child) => parent.appendChild(child))
  document.body.appendChild(chain[0])
  return chain[chain.length - 1]
}

describe('nearestScrollableAncestor', () => {
  afterEach(() => {
    document.body.innerHTML = ''
  })

  it.each(['auto', 'scroll', 'overlay'])('finds the closest ancestor with overflow-y: %s', (overflowY) => {
    const box = element(overflowY)
    const sentinel = nest(element('auto'), box, element(), element())

    expect(nearestScrollableAncestor(sentinel)).toBe(box)
  })

  it('skips ancestors that do not scroll', () => {
    const box = element('auto')
    const sentinel = nest(box, element('hidden'), element('visible'), element())

    expect(nearestScrollableAncestor(sentinel)).toBe(box)
  })

  it('returns null when only the page scrolls, also when body or html set overflow', () => {
    document.body.style.overflowY = 'auto'
    const sentinel = nest(element(), element())

    expect(nearestScrollableAncestor(sentinel)).toBeNull()
    document.body.style.overflowY = ''
  })

  it('returns null for a detached element or none', () => {
    expect(nearestScrollableAncestor(element())).toBeNull()
    expect(nearestScrollableAncestor(null)).toBeNull()
  })
})

describe('ScrollPagination root and rootMargin', () => {
  let uninstall: () => void

  beforeEach(() => {
    uninstall = installIntersectionObserverMock()
  })

  afterEach(() => {
    uninstall()
    document.body.innerHTML = ''
  })

  function mountInBox(props: Record<string, unknown>) {
    const Box = defineComponent({
      setup() {
        return () => h('div', { class: 'box', style: { overflowY: 'auto', maxHeight: '200px' } }, [
          h('div', { class: 'inner' }, [h(ScrollPagination, { pagination: morePages, ...props })])
        ])
      }
    })
    return mount(Box, { attachTo: document.body })
  }

  function observerOf(wrapper: ReturnType<typeof mount>): IntersectionObserver {
    const observers = intersectionObserversOf(wrapper.find('.grid-scroll-sentinel').element)
    expect(observers).toHaveLength(1)
    return observers[0]
  }

  it('observes against the viewport with a 100px margin by default, as before', () => {
    const wrapper = mountInBox({})

    expect(observerOf(wrapper).root).toBeNull()
    expect(observerOf(wrapper).rootMargin).toBe('100px')
  })

  it('observes against the nearest scrollable ancestor with root="auto"', () => {
    const wrapper = mountInBox({ root: 'auto' })

    expect(observerOf(wrapper).root).toBe(wrapper.find('.box').element)
  })

  it('observes against the viewport with root="auto" when no ancestor scrolls', () => {
    const wrapper = mount(ScrollPagination, { props: { pagination: morePages, root: 'auto' }, attachTo: document.body })

    expect(observerOf(wrapper).root).toBeNull()
  })

  it('observes against the element passed as root, with the given rootMargin', () => {
    const scroller = document.createElement('section')
    document.body.appendChild(scroller)
    const wrapper = mountInBox({ root: scroller, rootMargin: '0px 0px 300px 0px' })

    expect(observerOf(wrapper).root).toBe(scroller)
    expect(observerOf(wrapper).rootMargin).toBe('0px 0px 300px 0px')
  })

  it('observes again when root or rootMargin change, and still emits loadMore', async () => {
    const root = ref<'auto' | null>(null)
    const margin = ref('100px')
    const loads: number[] = []
    const Box = defineComponent({
      setup() {
        return () => h('div', { class: 'box', style: { overflowY: 'auto' } }, [
          h(ScrollPagination, {
            pagination: morePages,
            root: root.value,
            rootMargin: margin.value,
            onLoadMore: () => loads.push(1)
          })
        ])
      }
    })
    const wrapper = mount(Box, { attachTo: document.body })
    const sentinel = wrapper.find('.grid-scroll-sentinel').element

    root.value = 'auto'
    margin.value = '400px'
    await flushPromises()

    const observers = intersectionObserversOf(sentinel)
    expect(observers).toHaveLength(1)
    expect(observers[0].root).toBe(wrapper.find('.box').element)
    expect(observers[0].rootMargin).toBe('400px')

    triggerIntersection(sentinel)
    expect(loads).toHaveLength(1)
  })
})
