import { nextTick, ref, type Ref } from 'vue'
import type { RouteLocation, RouterLike } from '../types'

type RouteQuery = RouteLocation['query']

export interface MockRouter extends RouterLike {
  currentRoute: Ref<{ path: string, query: RouteQuery, hash: string }>
  /** Every location passed to `replace()`, oldest first. */
  replaced: RouteLocation[]
}

function withoutUndefined(query: RouteQuery): RouteQuery {
  return Object.fromEntries(Object.entries(query).filter(([, value]) => value !== undefined))
}

/**
 * A router for `QueryParamsStateProvider` and `HashStateProvider` in unit tests: `replace()` applies the
 * location to `currentRoute` at once. Assign `currentRoute.value` to act as a navigation from outside.
 */
export function createMockRouter(initialQuery: RouteQuery = {}, initialHash: string = ''): MockRouter {
  const currentRoute = ref({ path: '/', query: withoutUndefined(initialQuery), hash: initialHash })
  const replaced: RouteLocation[] = []
  return {
    currentRoute,
    replaced,
    replace(location: RouteLocation): void {
      replaced.push(location)
      currentRoute.value = {
        path: location.path,
        query: withoutUndefined(location.query),
        hash: location.hash ?? ''
      }
    }
  }
}

interface ObserverRecord {
  observer: IntersectionObserver
  callback: IntersectionObserverCallback
  elements: Set<Element>
}

const observers = new Set<ObserverRecord>()

class TriggerableIntersectionObserver {
  readonly root: Element | Document | null
  readonly rootMargin: string
  readonly thresholds: readonly number[] = [0]
  private readonly record: ObserverRecord

  constructor(callback: IntersectionObserverCallback, options: IntersectionObserverInit = {}) {
    this.root = options.root ?? null
    this.rootMargin = options.rootMargin ?? '0px'
    this.record = { observer: this as unknown as IntersectionObserver, callback, elements: new Set() }
    observers.add(this.record)
  }

  observe(element: Element): void {
    this.record.elements.add(element)
  }

  unobserve(element: Element): void {
    this.record.elements.delete(element)
  }

  disconnect(): void {
    this.record.elements.clear()
  }

  takeRecords(): IntersectionObserverEntry[] {
    return []
  }
}

type ObserverHost = { IntersectionObserver?: unknown }

/**
 * Replaces the global `IntersectionObserver` with one that `triggerIntersection()` drives.
 * Returns a function that puts the previous one back.
 */
export function installIntersectionObserverMock(): () => void {
  const host = globalThis as ObserverHost
  const previous = host.IntersectionObserver
  host.IntersectionObserver = TriggerableIntersectionObserver
  return () => {
    host.IntersectionObserver = previous
    observers.clear()
  }
}

function intersectionEntry(target: Element, isIntersecting: boolean): IntersectionObserverEntry {
  const bounds = target.getBoundingClientRect()
  return {
    target,
    isIntersecting,
    intersectionRatio: isIntersecting ? 1 : 0,
    boundingClientRect: bounds,
    intersectionRect: bounds,
    rootBounds: null,
    time: Date.now()
  }
}

/**
 * Tells the observers of `target`, and of every observed element inside it, that it entered
 * (default) or left the viewport. Returns how many observed elements were notified.
 */
export function triggerIntersection(target: Element, isIntersecting: boolean = true): number {
  let notified = 0
  for (const { observer, callback, elements } of [...observers]) {
    const entries = [...elements]
      .filter(element => element === target || target.contains(element))
      .map(element => intersectionEntry(element, isIntersecting))
    if (entries.length === 0) continue
    notified += entries.length
    callback(entries, observer)
  }
  return notified
}

/**
 * The observers that watch `target` or an element inside it, oldest first. Read `root` and `rootMargin`
 * of one to check what a `ScrollPagination` observes against.
 */
export function intersectionObserversOf(target: Element): IntersectionObserver[] {
  return [...observers]
    .filter(({ elements }) => [...elements].some(element => element === target || target.contains(element)))
    .map(({ observer }) => observer)
}

/**
 * Forgets the observers created so far, for example between tests.
 */
export function resetIntersectionObservers(): void {
  observers.clear()
}

export interface WaitForGridLoadedOptions {
  /** Milliseconds to wait before rejecting. Default 1000. */
  timeout?: number
}

const GRID_SELECTOR = '.grid'

function grids(root: ParentNode): Element[] {
  const self = 'matches' in root && (root as Element).matches(GRID_SELECTOR) ? [root as Element] : []
  return [...self, ...root.querySelectorAll(GRID_SELECTOR)]
}

function allLoaded(root: ParentNode): boolean {
  const found = grids(root)
  return found.length > 0
    && found.every(grid => grid.getAttribute('data-loaded') === 'true' && grid.getAttribute('aria-busy') !== 'true')
}

/**
 * Resolves when every Grid in `root` (default: the document) has loaded at least once and is not loading.
 * A load that a state change has just started counts: the check waits for the next Vue tick first.
 * Rejects when that has not happened after `timeout` milliseconds.
 */
export async function waitForGridLoaded(root: ParentNode = document, options: WaitForGridLoadedOptions = {}): Promise<void> {
  const timeout = options.timeout ?? 1000
  await nextTick()
  if (allLoaded(root)) return
  await new Promise<void>((resolve, reject) => {
    const observer = new MutationObserver(() => {
      if (!allLoaded(root)) return
      clearTimeout(timer)
      observer.disconnect()
      resolve()
    })
    const timer = setTimeout(() => {
      observer.disconnect()
      const state = grids(root).length === 0 ? 'no Grid was found' : 'a Grid is still loading'
      reject(new Error(`waitForGridLoaded: ${state} after ${timeout} ms`))
    }, timeout)
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-loaded', 'aria-busy']
    })
  })
}
