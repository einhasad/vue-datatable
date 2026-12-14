import { toValue, watch, type MaybeRefOrGetter, type WatchSource } from 'vue'

export interface ScrollAnchor {
  /** `data-row-key` of the first row that was in view. */
  rowKey: string
  /** Its distance from the top of the box, in pixels. */
  offset: number
}

export interface UseScrollAnchorOptions {
  /**
   * The rows the box shows, for example `items` of `useInfiniteScroll`. On every change the first row in
   * view keeps its place: it is read before the DOM updates and the box is scrolled back to it after.
   */
  rows?: WatchSource<unknown>
  /**
   * Scrolls the box to the top when it turns true, for example `loading` of `useInfiniteScroll`
   * (the list starts over), and leaves the next change of `rows` unanchored.
   */
  resetOn?: WatchSource<boolean>
  /** Elements that count as rows. Default `'[data-row-key]'`, which every `GridTable` row carries. */
  rowSelector?: string
}

export interface UseScrollAnchorReturn {
  /** The first row in view and its offset, or `null` when the box has no row in view. */
  capture: () => ScrollAnchor | null
  /** Scrolls the box so that the row of `anchor` is back at its offset. Returns whether that row was found. */
  restore: (anchor: ScrollAnchor | null) => boolean
  scrollToTop: () => void
}

const DEFAULT_ROW_SELECTOR = '[data-row-key]'

export function useScrollAnchor(
  box: MaybeRefOrGetter<HTMLElement | null | undefined>,
  options: UseScrollAnchorOptions = {}
): UseScrollAnchorReturn {
  const rowSelector = options.rowSelector ?? DEFAULT_ROW_SELECTOR

  function rowsOf(element: HTMLElement): HTMLElement[] {
    return [...element.querySelectorAll<HTMLElement>(rowSelector)].filter(row => row.dataset.rowKey !== undefined)
  }

  function capture(): ScrollAnchor | null {
    const element = toValue(box)
    if (!element) return null
    const top = element.getBoundingClientRect().top
    for (const row of rowsOf(element)) {
      const bounds = row.getBoundingClientRect()
      if (bounds.bottom > top) return { rowKey: row.dataset.rowKey!, offset: bounds.top - top }
    }
    return null
  }

  function restore(anchor: ScrollAnchor | null): boolean {
    const element = toValue(box)
    if (!element || !anchor) return false
    const row = rowsOf(element).find(candidate => candidate.dataset.rowKey === anchor.rowKey)
    if (!row) return false
    const shift = row.getBoundingClientRect().top - element.getBoundingClientRect().top - anchor.offset
    if (shift !== 0) element.scrollTop += shift
    return true
  }

  function scrollToTop(): void {
    const element = toValue(box)
    if (element) element.scrollTop = 0
  }

  let pending: ScrollAnchor | null = null
  let skipNextChange = false

  if (options.resetOn) {
    watch(options.resetOn, (startsOver) => {
      if (!startsOver) return
      skipNextChange = true
      scrollToTop()
    })
  }

  if (options.rows) {
    watch(options.rows, () => {
      pending = skipNextChange ? null : capture()
      skipNextChange = false
    }, { flush: 'pre' })
    watch(options.rows, () => {
      restore(pending)
      pending = null
    }, { flush: 'post' })
  }

  return { capture, restore, scrollToTop }
}
