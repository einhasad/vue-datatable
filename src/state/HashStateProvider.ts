import type { FilterValue, StateProvider, ReactiveState } from './StateProvider'
import type { SortState, RouterLike } from '../types'
import { createStateCore, firstFilterValue, normalizeFilterValue } from './stateCore'
import {
  applyUrlState,
  decodeSafely,
  formatSort,
  latestLocation,
  onExternalRouteChange,
  parseSort,
  replaceLocation,
  routeHash,
} from './routerSync'

export interface HashStateProviderConfig {
  router: RouterLike
  prefix?: string
}

export class HashStateProvider implements StateProvider {
  private readonly core = createStateCore()
  private readonly router: RouterLike
  private readonly prefix: string
  readonly state: ReactiveState = this.core.state

  constructor(config: HashStateProviderConfig) {
    this.router = config.router
    this.prefix = config.prefix ?? 'search'
    this.syncFromHash()
    onExternalRouteChange(this.router, routeHash, () => { this.syncFromHash() })
  }

  private paramName(key: string): string {
    return `${this.prefix}-${key}`
  }

  private syncFromHash(): void {
    const params = this.parseHash(routeHash(this.router.currentRoute.value))
    applyUrlState(this.core, this.readFilters(params), parseSort(firstFilterValue(params[this.paramName('sort')])))
  }

  private latestParams(): Record<string, FilterValue> {
    return this.parseHash(latestLocation(this.router).hash ?? '')
  }

  private parseHash(hash: string): Record<string, FilterValue> {
    if (!hash || hash === '#') return {}
    const valuesByKey = new Map<string, string[]>()
    for (const pair of hash.replace(/^#/, '').split('&')) {
      const idx = pair.indexOf('=')
      if (idx <= 0) continue
      const k = decodeSafely(pair.slice(0, idx))
      const v = decodeSafely(pair.slice(idx + 1))
      valuesByKey.set(k, [...(valuesByKey.get(k) ?? []), v])
    }
    return Object.fromEntries([...valuesByKey].map(([k, values]) => [k, values.length === 1 ? values[0] : values]))
  }

  private buildHash(params: Record<string, FilterValue>): string {
    const pairs = Object.entries(params)
      .filter(([, v]) => v !== '')
      .flatMap(([k, v]) => (Array.isArray(v) ? v : [v]).map(entry => `${encodeURIComponent(k)}=${encodeURIComponent(entry)}`))
    return pairs.length ? `#${pairs.join('&')}` : ''
  }

  private setHashParams(params: Record<string, FilterValue>): void {
    replaceLocation(this.router, { ...latestLocation(this.router), hash: this.buildHash(params) })
  }

  private readFilters(params: Record<string, FilterValue>): Record<string, FilterValue> {
    const filters: Record<string, FilterValue> = {}
    const prefixDash = `${this.prefix}-`
    const sortKey = this.paramName('sort')
    for (const [key, val] of Object.entries(params)) {
      const filter = normalizeFilterValue(val)
      if (key.startsWith(prefixDash) && key !== sortKey && filter !== null) {
        filters[key.slice(prefixDash.length)] = filter
      }
    }
    return filters
  }

  getValue(key: string): FilterValue | null { return this.core.getFilter(key) }
  setValue(key: string, value: FilterValue): void { this.setFilter(key, value) }
  deleteValue(key: string): void { this.clearFilter(key) }
  getAllValues(): Record<string, FilterValue> { return this.core.getAllFilters() }

  getFilter(key: string): FilterValue | null { return this.core.getFilter(key) }
  getAllFilters(): Record<string, FilterValue> { return this.core.getAllFilters() }

  setFilter(key: string, value: FilterValue): void {
    this.core.setFilterValue(key, value)
    const stored = this.core.getFilter(key)
    const params = this.latestParams()
    if (stored) {
      params[this.paramName(key)] = stored
    } else {
      delete params[this.paramName(key)]
    }
    this.setHashParams(params)
  }

  clearFilter(key: string): void {
    this.core.clearFilterValue(key)
    const params = this.latestParams()
    delete params[this.paramName(key)]
    this.setHashParams(params)
  }

  getSort(): SortState | null { return this.core.getSort() }

  setSort(field: string, order: 'asc' | 'desc'): void {
    this.core.setSortValue(field, order)
    const params = this.latestParams()
    params[this.paramName('sort')] = formatSort(field, order)
    this.setHashParams(params)
  }

  clearSort(): void {
    this.core.clearSortValue()
    const params = this.latestParams()
    delete params[this.paramName('sort')]
    this.setHashParams(params)
  }

  clear(): void {
    const params = this.latestParams()
    const prefixDash = `${this.prefix}-`
    for (const key of Object.keys(params)) {
      if (key.startsWith(prefixDash)) delete params[key]
    }
    this.core.clearAllValues()
    this.setHashParams(params)
  }
}
