import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { flushPromises, mount } from '@vue/test-utils'
import { ArrayDataProvider, Grid, GridTable, type Column } from '../src/index'

interface Row { id: number; name: string }

const columns: Column<Row>[] = [{ key: 'name', label: 'Name' }]
const STICKY = 'grid-table-wrapper--sticky-header'

describe('stickyHeader', () => {
  it('is off by default', async () => {
    const wrapper = mount(Grid as never, { props: { dataProvider: new ArrayDataProvider<Row>({ items: [] }), columns } })
    await flushPromises()

    expect(wrapper.find('.grid-table-wrapper').classes()).not.toContain(STICKY)
  })

  it('Grid passes it to the table wrapper', async () => {
    const wrapper = mount(Grid as never, {
      props: { dataProvider: new ArrayDataProvider<Row>({ items: [{ id: 1, name: 'A' }] }), columns, stickyHeader: true, loaderMode: 'overlay' }
    })
    await flushPromises()

    expect(wrapper.find('.grid-table-wrapper').classes()).toEqual(expect.arrayContaining([STICKY, 'grid-table-wrapper--overlay']))
  })

  it('GridTable takes it directly', () => {
    const wrapper = mount(GridTable as never, { props: { columns, items: [], stickyHeader: true } })

    expect(wrapper.find('.grid-table-wrapper').classes()).toContain(STICKY)
  })

  it('the default styles make thead sticky and stop the wrapper from being a scroll container', () => {
    const css = readFileSync(resolve(__dirname, '../src/grid-default-styles.css'), 'utf8')
    const rule = (selector: string): string => css.split(`${selector} {`)[1]?.split('}')[0] ?? ''

    expect(rule(`.${STICKY}`)).toContain('overflow: visible')
    expect(rule(`.${STICKY} > .grid-table > thead`)).toContain('position: sticky')
    expect(rule(`.${STICKY} > .grid-table > thead`)).toContain('top: var(--grid-sticky-header-top, 0)')
    expect(rule(`.${STICKY} > .grid-overlay--active`)).toContain('z-index: 2')
  })
})
