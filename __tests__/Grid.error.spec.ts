import { describe, expect, it, vi } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { defineComponent, h, nextTick, ref, type VNode } from 'vue'
import { Grid, CallbackDataProvider } from '../src/index'
import type { Column, DataProvider, LoadResult } from '../src/index'
import { withoutGetError } from './helpers'

interface TestItem {
  id: number
  name: string
}

interface ErrorScope {
  error: Error
  retry: () => Promise<void>
}

const columns: Column<TestItem>[] = [{ key: 'name', label: 'Name', sort: 'name' }]

function scriptedProvider(outcomes: Array<TestItem[] | Error | 'pending' | string>): CallbackDataProvider<TestItem> {
  const queue = [...outcomes]
  return new CallbackDataProvider<TestItem>({
    loadFn: (): Promise<LoadResult<TestItem>> => {
      const outcome = queue.shift()
      if (outcome === 'pending') return new Promise(() => {})
      if (Array.isArray(outcome)) return Promise.resolve({ items: outcome })
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors
      return Promise.reject(outcome)
    },
  })
}

const errorSlot = {
  error: (scope: ErrorScope) => h('div', { class: 'my-error' }, [
    h('span', { class: 'my-error__text' }, scope.error.message),
    h('button', { type: 'button', class: 'my-error__retry', onClick: () => { void scope.retry() } }, 'Retry'),
  ]),
}

describe('Grid #error slot', () => {
  it('renders nothing extra on a failed load when the slot is not used, and still emits error', async () => {
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider: scriptedProvider([new Error('boom')]), columns } })
    await flushPromises()

    expect(wrapper.find('.grid-error').exists()).toBe(false)
    expect(wrapper.find('.grid-empty-row').exists()).toBe(true)
    expect(wrapper.emitted('error')).toHaveLength(1)
  })

  it('renders the slot with the error as an alert and hides the empty state', async () => {
    const wrapper = mount(Grid<TestItem>, {
      props: { dataProvider: scriptedProvider([new Error('boom')]), columns },
      slots: errorSlot,
    })
    expect(wrapper.find('.grid-error').exists()).toBe(false)
    await flushPromises()

    const alert = wrapper.find('.grid-error')
    expect(alert.attributes('role')).toBe('alert')
    expect(alert.attributes('data-qa')).toBe('grid-error')
    expect(alert.find('.my-error__text').text()).toBe('boom')
    expect(wrapper.find('.grid-empty-row').exists()).toBe(false)
    expect(wrapper.emitted('error')).toHaveLength(1)
  })

  it('retry loads again and removes the error once a load succeeds', async () => {
    const wrapper = mount(Grid<TestItem>, {
      props: { dataProvider: scriptedProvider([new Error('boom'), [{ id: 1, name: 'Alice' }]]), columns },
      slots: errorSlot,
    })
    await flushPromises()

    await wrapper.find('.my-error__retry').trigger('click')
    await flushPromises()

    expect(wrapper.find('.grid-error').exists()).toBe(false)
    expect(wrapper.findAll('tr.grid-row')).toHaveLength(1)
    expect(wrapper.emitted('loaded')).toHaveLength(1)
  })

  it('keeps the error on screen while a retry is running and replaces it when the retry fails too', async () => {
    const wrapper = mount(Grid<TestItem>, {
      props: { dataProvider: scriptedProvider([new Error('first'), 'pending']), columns },
      slots: errorSlot,
    })
    await flushPromises()

    await wrapper.find('.my-error__retry').trigger('click')
    await flushPromises()

    expect(wrapper.find('.my-error__text').text()).toBe('first')
    expect(wrapper.attributes('aria-busy')).toBe('true')

    const failing = mount(Grid<TestItem>, {
      props: { dataProvider: scriptedProvider([new Error('first'), new Error('second')]), columns },
      slots: errorSlot,
    })
    await flushPromises()
    await failing.find('.my-error__retry').trigger('click')
    await flushPromises()

    expect(failing.find('.my-error__text').text()).toBe('second')
    expect(failing.emitted('error')).toHaveLength(2)
  })

  it('keeps the rows of the last successful load under the error', async () => {
    const dataProvider = scriptedProvider([[{ id: 1, name: 'Alice' }], new Error('reload failed')])
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider, columns }, slots: errorSlot })
    await flushPromises()
    expect(wrapper.find('.grid-error').exists()).toBe(false)

    await wrapper.get('button.grid-sort-link').trigger('click')
    await flushPromises()

    expect(wrapper.find('.my-error__text').text()).toBe('reload failed')
    expect(wrapper.findAll('tr.grid-row')).toHaveLength(1)
  })

  it('drops its error after a load the consumer started has finished', async () => {
    const dataProvider = scriptedProvider([new Error('boom'), [{ id: 1, name: 'Alice' }]])
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider, columns }, slots: errorSlot })
    await flushPromises()
    expect(wrapper.find('.grid-error').exists()).toBe(true)

    await dataProvider.refresh()
    await flushPromises()

    expect(wrapper.find('.grid-error').exists()).toBe(false)
    expect(wrapper.findAll('tr.grid-row')).toHaveLength(1)
  })

  it('ignores the failure of a load that a newer load of the Grid has replaced', async () => {
    const settle: Array<{ resolve: (result: LoadResult<TestItem>) => void; reject: (error: Error) => void }> = []
    const dataProvider = new CallbackDataProvider<TestItem>({
      loadFn: () => new Promise<LoadResult<TestItem>>((resolve, reject) => { settle.push({ resolve, reject }) }),
    })
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider, columns }, slots: errorSlot })
    await flushPromises()
    await wrapper.get('button.grid-sort-link').trigger('click')
    await flushPromises()
    expect(settle).toHaveLength(2)

    settle[1].resolve({ items: [{ id: 1, name: 'Alice' }] })
    await flushPromises()
    settle[0].reject(new Error('stale'))
    await flushPromises()

    expect(wrapper.find('.grid-error').exists()).toBe(false)
    expect(wrapper.findAll('tr.grid-row')).toHaveLength(1)
    expect(wrapper.emitted('error')).toHaveLength(1)
  })

  it('wraps a rejection that is not an Error', async () => {
    const wrapper = mount(Grid<TestItem>, {
      props: { dataProvider: scriptedProvider(['plain failure']), columns },
      slots: errorSlot,
    })
    await flushPromises()

    expect(wrapper.find('.my-error__text').text()).toBe('plain failure')
  })

  it('follows getError() of a provider that implements it, also for loads the Grid did not start', async () => {
    const providerError = ref<Error | null>(null)
    const loadFn = vi.fn().mockResolvedValue({ items: [] })
    const dataProvider = Object.assign(new CallbackDataProvider<TestItem>({ loadFn }), {
      getError: (): Error | null => providerError.value,
    })
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider, columns }, slots: errorSlot })
    await flushPromises()
    expect(wrapper.find('.grid-error').exists()).toBe(false)

    providerError.value = new Error('from provider')
    await flushPromises()
    expect(wrapper.find('.my-error__text').text()).toBe('from provider')

    providerError.value = null
    await flushPromises()
    expect(wrapper.find('.grid-error').exists()).toBe(false)
  })
})

describe('Grid #error slot: a provider with its own retry()', () => {
  function providerWithRetry(retry: () => Promise<void>): { dataProvider: DataProvider<TestItem>; refresh: ReturnType<typeof vi.spyOn> } {
    const source = scriptedProvider([new Error('boom'), [{ id: 1, name: 'Alice' }]])
    const refresh = vi.spyOn(source, 'refresh')
    return { dataProvider: Object.assign(source, { retry }), refresh }
  }

  it('asks the provider to repeat its failed load instead of reloading', async () => {
    const retry = vi.fn(() => Promise.resolve())
    const { dataProvider, refresh } = providerWithRetry(retry)
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider, columns }, slots: errorSlot })
    await flushPromises()

    await wrapper.find('.my-error__retry').trigger('click')
    await flushPromises()

    expect(retry).toHaveBeenCalledTimes(1)
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('emits loaded when the retry changed the rows and nothing when it did not', async () => {
    const { dataProvider } = providerWithRetry(() => Promise.resolve())
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider, columns }, slots: errorSlot })
    await flushPromises()

    await wrapper.find('.my-error__retry').trigger('click')
    await flushPromises()
    expect(wrapper.emitted('loaded')).toBeUndefined()

    dataProvider.retry = () => dataProvider.load().then(() => {})
    await wrapper.find('.my-error__retry').trigger('click')
    await flushPromises()

    expect(wrapper.findAll('tr.grid-row')).toHaveLength(1)
    expect(wrapper.emitted('loaded')).toHaveLength(1)
  })

  it('emits error and does not reject when the provider retry rejects', async () => {
    const { dataProvider } = providerWithRetry(() => Promise.reject(new Error('still down')))
    let retried: Promise<void> | undefined
    const wrapper = mount(Grid<TestItem>, {
      props: { dataProvider, columns },
      slots: { error: (scope: ErrorScope) => h('button', { class: 'again', onClick: () => { retried = scope.retry() } }) },
    })
    await flushPromises()

    await wrapper.find('.again').trigger('click')

    await expect(retried).resolves.toBeUndefined()
    expect(wrapper.emitted('error')).toEqual([[new Error('boom')], [new Error('still down')]])
  })
})

describe('Grid #error slot: a provider with retry() and without getError()', () => {
  it('drops the error when the retry resolves and shows the new failure when it rejects', async () => {
    const source = scriptedProvider([new Error('boom')])
    const retry = vi.fn()
      .mockRejectedValueOnce(new Error('still down'))
      .mockImplementationOnce(() => {
        source.setRows([{ id: 1, name: 'Alice' }])
        return Promise.resolve()
      })
    const dataProvider: DataProvider<TestItem> = { ...withoutGetError(source), retry }
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider, columns }, slots: errorSlot })
    await flushPromises()
    expect(wrapper.find('.my-error__text').text()).toBe('boom')

    await wrapper.find('.my-error__retry').trigger('click')
    await flushPromises()
    expect(wrapper.find('.my-error__text').text()).toBe('still down')

    await wrapper.find('.my-error__retry').trigger('click')
    await flushPromises()

    expect(wrapper.find('.grid-error').exists()).toBe(false)
    expect(wrapper.findAll('tr.grid-row')).toHaveLength(1)
  })
})

describe('Grid #error slot: a provider without getError()', () => {
  function mountOn(outcomes: Parameters<typeof scriptedProvider>[0]) {
    const dataProvider = withoutGetError(scriptedProvider(outcomes))
    return { dataProvider, wrapper: mount(Grid<TestItem>, { props: { dataProvider, columns }, slots: errorSlot }) }
  }

  it('shows the failure of a load the Grid started and removes it after a retry that succeeds', async () => {
    const { wrapper } = mountOn([new Error('boom'), [{ id: 1, name: 'Alice' }]])
    await flushPromises()
    expect(wrapper.find('.my-error__text').text()).toBe('boom')

    await wrapper.find('.my-error__retry').trigger('click')
    await flushPromises()

    expect(wrapper.find('.grid-error').exists()).toBe(false)
    expect(wrapper.findAll('tr.grid-row')).toHaveLength(1)
  })

  it('wraps a rejection that is not an Error', async () => {
    const { wrapper } = mountOn(['plain failure'])
    await flushPromises()

    expect(wrapper.find('.my-error__text').text()).toBe('plain failure')
  })

  it('removes the error when a load the consumer started has finished', async () => {
    const { wrapper, dataProvider } = mountOn([new Error('boom'), [{ id: 1, name: 'Alice' }]])
    await flushPromises()
    expect(wrapper.find('.grid-error').exists()).toBe(true)

    await dataProvider.refresh()
    await flushPromises()

    expect(wrapper.find('.grid-error').exists()).toBe(false)
    expect(wrapper.findAll('tr.grid-row')).toHaveLength(1)
  })

  it('does not show the failure of a load the Grid did not start', async () => {
    const { wrapper, dataProvider } = mountOn([[{ id: 1, name: 'Alice' }], new Error('reload failed')])
    await flushPromises()

    await dataProvider.refresh().catch(() => {})
    await flushPromises()

    expect(wrapper.find('.grid-error').exists()).toBe(false)
    expect(wrapper.findAll('tr.grid-row')).toHaveLength(1)
  })

  it('ignores the failure of a load that a newer load of the Grid has replaced', async () => {
    const settle: Array<{ resolve: (result: LoadResult<TestItem>) => void; reject: (error: Error) => void }> = []
    const dataProvider = withoutGetError(new CallbackDataProvider<TestItem>({
      loadFn: () => new Promise<LoadResult<TestItem>>((resolve, reject) => { settle.push({ resolve, reject }) }),
    }))
    const wrapper = mount(Grid<TestItem>, { props: { dataProvider, columns }, slots: errorSlot })
    await flushPromises()
    await wrapper.get('button.grid-sort-link').trigger('click')
    await flushPromises()

    settle[1].resolve({ items: [{ id: 1, name: 'Alice' }] })
    await flushPromises()
    settle[0].reject(new Error('stale'))
    await flushPromises()

    expect(wrapper.find('.grid-error').exists()).toBe(false)
    expect(wrapper.findAll('tr.grid-row')).toHaveLength(1)
  })
})

describe('Grid #error slot: one live region', () => {
  const KitAlert = defineComponent({
    props: { message: { type: String, required: true } },
    setup: props => (): VNode => h('div', { class: 'kit-alert', role: 'alert' }, props.message),
  })

  function failedGrid(error: (scope: ErrorScope) => VNode) {
    return mount(Grid<TestItem>, {
      props: { dataProvider: scriptedProvider([new Error('boom')]), columns },
      slots: { error },
    })
  }

  it('leaves the announcement to slot content that has role="alert" itself', async () => {
    const wrapper = failedGrid(scope => h('div', { class: 'my-alert', role: 'alert' }, scope.error.message))
    await flushPromises()

    const container = wrapper.find('.grid-error')
    expect(container.attributes('role')).toBeUndefined()
    expect(container.attributes('data-qa')).toBe('grid-error')
    expect(wrapper.findAll('[role="alert"]').map(alert => alert.classes())).toEqual([['my-alert']])
  })

  it('finds the alert that a component in the slot renders in its own template', async () => {
    const wrapper = failedGrid(scope => h('section', [h(KitAlert, { message: scope.error.message })]))
    await flushPromises()

    expect(wrapper.find('.grid-error').attributes('role')).toBeUndefined()
    expect(wrapper.findAll('[role="alert"]').map(alert => alert.text())).toEqual(['boom'])
  })

  it.each([
    { role: 'status' },
    { 'aria-live': 'polite' },
    { 'aria-live': 'assertive' },
  ])('leaves the announcement to slot content with %o', async (liveRegion) => {
    const wrapper = failedGrid(scope => h('p', liveRegion, scope.error.message))
    await flushPromises()

    expect(wrapper.find('.grid-error').attributes('role')).toBeUndefined()
  })

  it('keeps role="alert" on the container when the content only switches a live region off', async () => {
    const wrapper = failedGrid(scope => h('p', { 'aria-live': 'off' }, scope.error.message))
    await flushPromises()

    expect(wrapper.find('.grid-error').attributes('role')).toBe('alert')
  })

  it('drops the container role in the flush that inserts the error', async () => {
    const providerError = ref<Error | null>(null)
    const dataProvider = Object.assign(new CallbackDataProvider<TestItem>({ loadFn: () => Promise.resolve({ items: [] }) }), {
      getError: (): Error | null => providerError.value,
    })
    const wrapper = mount(Grid<TestItem>, {
      props: { dataProvider, columns },
      slots: { error: (scope: ErrorScope) => h(KitAlert, { message: scope.error.message }) },
    })
    await flushPromises()

    providerError.value = new Error('boom')
    await nextTick()

    expect(wrapper.find('.kit-alert').text()).toBe('boom')
    expect(wrapper.find('.grid-error').attributes('role')).toBeUndefined()
  })

  it('announces through the container again when a later error renders without a live region', async () => {
    const wrapper = mount(Grid<TestItem>, {
      props: { dataProvider: scriptedProvider([new Error('with alert'), new Error('plain')]), columns },
      slots: {
        error: (scope: ErrorScope) => scope.error.message === 'plain'
          ? h('p', { class: 'plain-error' }, [scope.error.message, h('button', { type: 'button', onClick: () => { void scope.retry() } }, 'Retry')])
          : h('div', [h(KitAlert, { message: scope.error.message }), h('button', { type: 'button', onClick: () => { void scope.retry() } }, 'Retry')]),
      },
    })
    await flushPromises()
    expect(wrapper.find('.grid-error').attributes('role')).toBeUndefined()

    await wrapper.find('.grid-error button').trigger('click')
    await flushPromises()

    expect(wrapper.find('.plain-error').exists()).toBe(true)
    expect(wrapper.find('.grid-error').attributes('role')).toBe('alert')
  })

  it('gives the container its role back for the next error after the first one went away', async () => {
    const wrapper = mount(Grid<TestItem>, {
      props: { dataProvider: scriptedProvider([new Error('first'), [{ id: 1, name: 'Alice' }], new Error('second')]), columns },
      slots: errorSlot,
    })
    await flushPromises()
    expect(wrapper.find('.grid-error').attributes('role')).toBe('alert')

    await wrapper.find('.my-error__retry').trigger('click')
    await flushPromises()
    expect(wrapper.find('.grid-error').exists()).toBe(false)

    await wrapper.find('[data-qa="sort-name"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('.my-error__text').text()).toBe('second')
    expect(wrapper.find('.grid-error').attributes('role')).toBe('alert')
  })
})
