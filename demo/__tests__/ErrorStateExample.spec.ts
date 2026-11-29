import { describe, it, expect } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import ErrorStateExample from '../components/ErrorStateExample.vue'
import { mountExample } from './helpers'

type Wrapper = ReturnType<typeof mountExample>['wrapper']

async function setServerDown(wrapper: Wrapper, down: boolean): Promise<void> {
  await wrapper.get('[data-action="server-down"]').setValue(down)
}

async function sortByOrder(wrapper: Wrapper): Promise<void> {
  await wrapper.get('button.grid-sort-link').trigger('click')
  await flushPromises()
}

describe('ErrorStateExample', () => {
  it('shows the orders and no error while the server answers', async () => {
    const { wrapper } = mountExample(ErrorStateExample)
    await flushPromises()

    expect(wrapper.findAll('tbody tr.grid-row')).toHaveLength(4)
    expect(wrapper.find('.grid-error').exists()).toBe(false)
  })

  it('shows the error above the rows it already has when a reload fails', async () => {
    const { wrapper } = mountExample(ErrorStateExample)
    await flushPromises()
    await setServerDown(wrapper, true)

    await sortByOrder(wrapper)

    const alert = wrapper.get('.grid-error')
    expect(alert.attributes('role')).toBe('alert')
    expect(alert.text()).toContain('Could not load the orders: 503 Service Unavailable')
    expect(wrapper.findAll('tbody tr.grid-row')).toHaveLength(4)
  })

  it('keeps the error when "Try again" fails and removes it once the server is back', async () => {
    const { wrapper } = mountExample(ErrorStateExample)
    await flushPromises()
    await setServerDown(wrapper, true)
    await sortByOrder(wrapper)

    await wrapper.get('[data-action="retry"]').trigger('click')
    await flushPromises()
    expect(wrapper.find('.grid-error').exists()).toBe(true)

    await setServerDown(wrapper, false)
    await wrapper.get('[data-action="retry"]').trigger('click')
    await flushPromises()

    expect(wrapper.find('.grid-error').exists()).toBe(false)
    expect(wrapper.findAll('tbody tr.grid-row')).toHaveLength(4)
  })

  it('labels the switch and uses real buttons', async () => {
    const { wrapper } = mountExample(ErrorStateExample)
    await flushPromises()
    await setServerDown(wrapper, true)
    await sortByOrder(wrapper)

    expect(wrapper.get('label.es-switch').text()).toBe('Server is down')
    expect(wrapper.get('[data-action="retry"]').attributes('type')).toBe('button')
  })
})
