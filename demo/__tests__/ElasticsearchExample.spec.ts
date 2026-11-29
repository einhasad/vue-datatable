import { describe, it, expect, vi, afterEach } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import ElasticsearchExample from '../components/ElasticsearchExample.vue'
import * as orderSearch from '../data/orderSearch'
import { mountExample } from './helpers'

type Example = ReturnType<typeof mountExample>['wrapper']

function parts(wrapper: Example): string[] {
  return wrapper.findAll('tbody tr.grid-row').map(row => row.findAll('td')[0].text())
}

function requestBody(wrapper: Example): { query: unknown, aggs: { by_part: { composite: { after?: unknown } } } } {
  return JSON.parse(wrapper.find('[data-qa="es-request"]').text())
}

async function mountLoaded() {
  const mounted = mountExample(ElasticsearchExample)
  await mounted.router.isReady()
  await flushPromises()
  return mounted
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ElasticsearchExample', () => {
  it('shows the first five parts as rows, built from the composite buckets', async () => {
    const { wrapper } = await mountLoaded()

    expect(parts(wrapper)).toEqual(['Air filter', 'Alternator', 'Battery', 'Brake pad', 'Clutch kit'])
    expect(wrapper.find('[data-qa="es-first"]').attributes('disabled')).toBeDefined()
    expect(wrapper.find('[data-qa="es-next"]').attributes('disabled')).toBeUndefined()
  })

  it('always sends the cancelled filter inside the query', async () => {
    const { wrapper } = await mountLoaded()

    expect(requestBody(wrapper).query).toEqual({ bool: { filter: [{ term: { cancelled: false } }] } })
  })

  it('Next loads the following buckets with one request and keeps the cursor in the URL', async () => {
    const search = vi.spyOn(orderSearch, 'searchOrderLines')
    const { wrapper, router } = await mountLoaded()
    search.mockClear()

    await wrapper.find('[data-qa="es-next"]').trigger('click')
    await flushPromises()

    expect(parts(wrapper)).toEqual(['Door seal', 'Fuel pump', 'Headlight', 'Oil filter', 'Radiator'])
    expect(search).toHaveBeenCalledOnce()
    expect(router.currentRoute.value.query['es-after-by_part']).toBe('{"part":"Clutch kit"}')
    expect(requestBody(wrapper).aggs.by_part.composite.after).toEqual({ part: 'Clutch kit' })
    expect(wrapper.find('[data-qa="es-first"]').attributes('disabled')).toBeUndefined()
  })

  it('disables Next on the last page and First page goes back', async () => {
    const { wrapper, router } = await mountLoaded()
    await wrapper.find('[data-qa="es-next"]').trigger('click')
    await flushPromises()
    await wrapper.find('[data-qa="es-next"]').trigger('click')
    await flushPromises()

    expect(parts(wrapper)).toEqual(['Spark plug', 'Timing belt', 'Wiper blade'])
    expect(wrapper.find('[data-qa="es-next"]').attributes('disabled')).toBeDefined()

    await wrapper.find('[data-qa="es-first"]').trigger('click')
    await flushPromises()

    expect(parts(wrapper)[0]).toBe('Air filter')
    expect(router.currentRoute.value.query['es-after-by_part']).toBeUndefined()
  })

  it('a filter becomes a clause, starts from the first page and drops the cursor', async () => {
    const search = vi.spyOn(orderSearch, 'searchOrderLines')
    const { wrapper, router } = await mountLoaded()
    await wrapper.find('[data-qa="es-next"]').trigger('click')
    await flushPromises()
    search.mockClear()

    await wrapper.find('[data-qa="es-status"]').setValue('returned')
    await flushPromises()

    expect(parts(wrapper)).toEqual(['Air filter', 'Alternator', 'Battery', 'Brake pad'])
    expect(search).toHaveBeenCalledOnce()
    expect(router.currentRoute.value.query['es-after-by_part']).toBeUndefined()
    expect(router.currentRoute.value.query['es-status']).toBe('returned')
    expect(requestBody(wrapper).query).toEqual({
      bool: { filter: [{ term: { cancelled: false } }, { term: { status: 'returned' } }] }
    })
    expect(wrapper.find('[data-qa="es-next"]').attributes('disabled')).toBeDefined()
  })

  it('the part search narrows the buckets and the total', async () => {
    const { wrapper } = await mountLoaded()
    const allItems = wrapper.find('[data-qa="es-total"]').text()

    await wrapper.find('[data-qa="es-part"]').setValue('filter')
    await flushPromises()

    expect(parts(wrapper)).toEqual(['Air filter', 'Oil filter'])
    expect(wrapper.find('[data-qa="es-total"]').text()).not.toBe(allItems)
  })

  it('opens the page of a cursor that is in the URL', async () => {
    const { router } = mountExample(ElasticsearchExample)
    await router.isReady()
    await router.replace({ query: { 'es-after-by_part': '{"part":"Radiator"}' } })

    const { wrapper } = mountExample(ElasticsearchExample, { router })
    await flushPromises()

    expect(parts(wrapper)).toEqual(['Spark plug', 'Timing belt', 'Wiper blade'])
    expect(wrapper.find('[data-qa="es-first"]').attributes('disabled')).toBeUndefined()
  })
})
