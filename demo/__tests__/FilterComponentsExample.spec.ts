import { describe, it, expect } from 'vitest'
import { flushPromises } from '@vue/test-utils'
import FilterComponentsExample from '../components/FilterComponentsExample.vue'
import { mountExample } from './helpers'

type Wrapper = ReturnType<typeof mountExample>['wrapper']

function titles(wrapper: Wrapper): string[] {
  return wrapper.findAll('tbody tr.grid-row').map(row => row.findAll('td')[1].text())
}

async function check(wrapper: Wrapper, option: string, checked: boolean): Promise<void> {
  const label = wrapper.findAll('.filter-checks__option').find(candidate => candidate.text() === option)
  if (!label) throw new Error(`option ${option} not found`)
  await label.get('input').setValue(checked)
  await flushPromises()
}

describe('FilterComponentsExample', () => {
  it('filters by every checked status and shows all rows again when none is checked', async () => {
    const { wrapper } = mountExample(FilterComponentsExample)
    await flushPromises()
    expect(titles(wrapper)).toHaveLength(6)

    await check(wrapper, 'Open', true)
    expect(titles(wrapper)).toEqual(['Login page is slow', 'Search ignores accents'])

    await check(wrapper, 'Closed', true)
    expect(titles(wrapper)).toEqual([
      'Login page is slow',
      'Typo in the invoice footer',
      'Search ignores accents',
      'Dark mode contrast'
    ])

    await check(wrapper, 'Open', false)
    await check(wrapper, 'Closed', false)
    expect(titles(wrapper)).toHaveLength(6)
  })

  it('keeps the built-in text filter next to the registered one', async () => {
    const { wrapper } = mountExample(FilterComponentsExample)
    await flushPromises()

    await wrapper.get('input.grid-search-input').setValue('export')
    await flushPromises()

    expect(titles(wrapper)).toEqual(['Export misses a column'])
  })

  it('names the checkbox group and labels every checkbox', async () => {
    const { wrapper } = mountExample(FilterComponentsExample)
    await flushPromises()

    const group = wrapper.get('.filter-checks')
    expect(group.attributes('role')).toBe('group')
    expect(group.attributes('aria-label')).toBe('Filter by status')
    for (const option of group.findAll('.filter-checks__option')) {
      expect(option.element.tagName).toBe('LABEL')
      expect(option.find('input[type="checkbox"]').exists()).toBe(true)
      expect(option.text()).not.toBe('')
    }
  })
})
