import { describe, it, expect, vi } from 'vitest'
import { computed, h } from 'vue'
import { mount, flushPromises } from '@vue/test-utils'
import { CallbackDataProvider } from '../src/providers/CallbackDataProvider'
import { ElasticSearchDataProvider, type ElasticResponse } from '../src/providers/ElasticSearchDataProvider'
import { Grid } from '../src/index'
import type { Column, DataProvider, LoadResult } from '../src/types'

interface Doc {
  id: number
  name: string
}

const alice: Doc = { id: 1, name: 'Alice' }
const columns: Column<Doc>[] = [{ key: 'name', label: 'Name' }]

function esResponse(docs: Doc[]): ElasticResponse<Doc> {
  return {
    hits: {
      total: { value: docs.length, relation: 'eq' },
      hits: docs.map(doc => ({ _id: String(doc.id), _source: doc }))
    }
  }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

interface Source {
  provider: DataProvider<Doc> & { getError(): Error | null }
  respond: ReturnType<typeof vi.fn>
  rows: (docs: Doc[]) => unknown
}

function callbackSource(): Source {
  const respond = vi.fn()
  const provider = new CallbackDataProvider<Doc>({ loadFn: respond })
  return { provider, respond, rows: (docs): LoadResult<Doc> => ({ items: docs }) }
}

function elasticSource(): Source {
  const respond = vi.fn()
  const provider = new ElasticSearchDataProvider<Doc>({ url: '/search', httpClient: respond })
  return { provider, respond, rows: esResponse }
}

function mountWithErrorSlot(provider: DataProvider<Doc>) {
  return mount(Grid as never, {
    props: { dataProvider: provider, columns },
    slots: { error: ({ error }: { error: Error }) => h('p', { class: 'failure' }, error.message) }
  })
}

function rowNames(wrapper: ReturnType<typeof mountWithErrorSlot>): string[] {
  return wrapper.findAll('tbody tr.grid-row').map(row => row.text())
}

describe.each([
  ['CallbackDataProvider', callbackSource],
  ['ElasticSearchDataProvider', elasticSource]
])('%s.getError()', (_name, createSource) => {
  it('is null before the first load and after a load that succeeded', async () => {
    const { provider, respond, rows } = createSource()
    respond.mockResolvedValue(rows([alice]))

    expect(provider.getError()).toBeNull()
    await provider.load()

    expect(provider.getError()).toBeNull()
  })

  it('returns the failure of the last load and still rejects the load', async () => {
    const { provider, respond } = createSource()
    const failure = new Error('503 Service Unavailable')
    respond.mockRejectedValue(failure)

    await expect(provider.load()).rejects.toBe(failure)

    expect(provider.getError()).toBe(failure)
  })

  it('wraps a rejection that is not an Error', async () => {
    const { provider, respond } = createSource()
    respond.mockRejectedValue('offline')

    await expect(provider.refresh()).rejects.toBe('offline')

    expect(provider.getError()).toBeInstanceOf(Error)
    expect(provider.getError()?.message).toBe('offline')
  })

  it('keeps the error while the next load runs and clears it when that load succeeds', async () => {
    const { provider, respond, rows } = createSource()
    const retry = deferred<unknown>()
    respond.mockRejectedValueOnce(new Error('first failed')).mockReturnValueOnce(retry.promise)

    await provider.load().catch(() => {})
    const retried = provider.load()
    expect(provider.getError()?.message).toBe('first failed')

    retry.resolve(rows([alice]))
    await retried

    expect(provider.getError()).toBeNull()
  })

  it('ignores the failure of a superseded load', async () => {
    const { provider, respond, rows } = createSource()
    const older = deferred<unknown>()
    respond.mockReturnValueOnce(older.promise).mockResolvedValueOnce(rows([alice]))

    const olderLoad = provider.load()
    await provider.load()
    older.reject(new Error('older failed'))
    await olderLoad.catch(() => {})

    expect(provider.getError()).toBeNull()
  })

  it('is reactive', async () => {
    const { provider, respond } = createSource()
    respond.mockRejectedValue(new Error('down'))
    const message = computed(() => provider.getError()?.message ?? 'none')

    expect(message.value).toBe('none')
    await provider.load().catch(() => {})

    expect(message.value).toBe('down')
  })

  it('feeds the Grid #error slot for a load the Grid did not start', async () => {
    const { provider, respond, rows } = createSource()
    respond.mockResolvedValueOnce(rows([alice])).mockRejectedValueOnce(new Error('refresh failed'))
    const wrapper = mountWithErrorSlot(provider)
    await flushPromises()
    expect(wrapper.find('.failure').exists()).toBe(false)

    await provider.refresh().catch(() => {})
    await flushPromises()

    expect(wrapper.find('[data-qa="grid-error"] .failure').text()).toBe('refresh failed')
  })

  it('a successful silent refresh clears #error', async () => {
    const { provider, respond, rows } = createSource()
    respond.mockRejectedValueOnce(new Error('first load failed')).mockResolvedValueOnce(rows([alice]))
    const wrapper = mountWithErrorSlot(provider)
    await flushPromises()
    expect(wrapper.find('[data-qa="grid-error"] .failure').text()).toBe('first load failed')

    await provider.refresh({ silent: true })
    await flushPromises()

    expect(wrapper.find('[data-qa="grid-error"]').exists()).toBe(false)
    expect(rowNames(wrapper)).toEqual(['Alice'])
  })

  it('keeps #error when the silent refresh after a failed Grid load fails too', async () => {
    const { provider, respond } = createSource()
    respond.mockRejectedValueOnce(new Error('first load failed')).mockRejectedValueOnce(new Error('poll failed'))
    const wrapper = mountWithErrorSlot(provider)
    await flushPromises()

    await provider.refresh({ silent: true }).catch(() => {})
    await flushPromises()

    expect(wrapper.find('[data-qa="grid-error"] .failure').text()).toBe('first load failed')
  })

  it('does not show the failure of a Grid load that a load of the consumer has replaced', async () => {
    const { provider, respond, rows } = createSource()
    const gridLoad = deferred<unknown>()
    respond.mockReturnValueOnce(gridLoad.promise).mockResolvedValueOnce(rows([alice]))
    const wrapper = mountWithErrorSlot(provider)
    await flushPromises()

    await provider.refresh()
    gridLoad.reject(new Error('replaced load failed'))
    await flushPromises()

    expect(wrapper.find('[data-qa="grid-error"]').exists()).toBe(false)
    expect(rowNames(wrapper)).toEqual(['Alice'])
  })
})
