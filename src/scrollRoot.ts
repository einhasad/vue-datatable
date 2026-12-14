const SCROLLING_OVERFLOW = new Set(['auto', 'scroll', 'overlay'])

export function nearestScrollableAncestor(element: Element | null): HTMLElement | null {
  if (typeof getComputedStyle !== 'function') return null
  const document = element?.ownerDocument
  for (let parent = element?.parentElement ?? null; parent; parent = parent.parentElement) {
    if (parent === document?.body || parent === document?.documentElement) return null
    if (SCROLLING_OVERFLOW.has(getComputedStyle(parent).overflowY)) return parent
  }
  return null
}
