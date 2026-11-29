import { describe, it, expect } from 'vitest'
import { toQueryParams } from '../../src/state/toQueryParams'
import { InMemoryStateProvider } from '../../src/state/InMemoryStateProvider'
import { QueryParamsStateProvider } from '../../src/state/QueryParamsStateProvider'
import { createMockRouter } from '../helpers'

function stateWith(filters: Record<string, string | string[]>, sort?: [string, 'asc' | 'desc']): InMemoryStateProvider {
  const state = new InMemoryStateProvider()
  for (const [name, value] of Object.entries(filters)) state.setFilter(name, value)
  if (sort) state.setSort(sort[0], sort[1])
  return state
}

describe('toQueryParams', () => {
  it('returns the filters and a signed sort param', () => {
    const state = stateWith({ status: 'open', q: 'lamp' }, ['name', 'desc'])

    expect(toQueryParams(state)).toEqual({ status: 'open', q: 'lamp', sort: '-name' })
  })

  it('writes an ascending sort without a sign', () => {
    expect(toQueryParams(stateWith({}, ['name', 'asc']))).toEqual({ sort: 'name' })
  })

  it('returns an empty object for an empty state', () => {
    expect(toQueryParams(new InMemoryStateProvider())).toEqual({})
  })

  it('keeps a multi-value filter as an array', () => {
    expect(toQueryParams(stateWith({ status: ['open', 'held'] }))).toEqual({ status: ['open', 'held'] })
  })

  it('leaves out the reserved page key', () => {
    const state = stateWith({ status: 'open' })
    state.setValue('page', '3')

    expect(toQueryParams(state)).toEqual({ status: 'open' })
  })

  it('leaves out excluded filters', () => {
    const state = stateWith({ status: 'open', q: 'lamp', owner: '7' }, ['name', 'asc'])

    expect(toQueryParams(state, { exclude: ['q', 'owner'] })).toEqual({ status: 'open', sort: 'name' })
  })

  it('leaves out the sort when sort is excluded', () => {
    const state = stateWith({ status: 'open' }, ['name', 'desc'])

    expect(toQueryParams(state, { exclude: ['sort'] })).toEqual({ status: 'open' })
  })

  it("writes field and order params with sortFormat 'field-order'", () => {
    const state = stateWith({ status: 'open' }, ['name', 'desc'])

    expect(toQueryParams(state, { sortFormat: 'field-order' })).toEqual({ status: 'open', sort: 'name', order: 'desc' })
  })

  it('merges the params a sortFormat function returns', () => {
    const state = stateWith({ status: 'open' }, ['name', 'desc'])

    const params = toQueryParams(state, { sortFormat: sort => ({ orderBy: `${sort.field}:${sort.order}` }) })

    expect(params).toEqual({ status: 'open', orderBy: 'name:desc' })
  })

  it('lets the sort param win over a filter of the same name', () => {
    const state = stateWith({ sort: 'a filter called sort' }, ['name', 'asc'])

    expect(toQueryParams(state)).toEqual({ sort: 'name' })
  })

  it('returns arrays the caller may change without touching the state', () => {
    const state = stateWith({ status: ['open', 'held'] })

    const params = toQueryParams(state)
    ;(params.status as string[]).push('closed')

    expect(state.getFilter('status')).toEqual(['open', 'held'])
  })

  it('reads a URL state provider without its prefix', () => {
    const router = createMockRouter({ 'users-status': 'open', 'users-sort': '-name', 'users-page': '2', other: 'x' })
    const state = new QueryParamsStateProvider({ router, prefix: 'users' })

    expect(toQueryParams(state)).toEqual({ status: 'open', sort: '-name' })
  })
})
