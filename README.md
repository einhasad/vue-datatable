# @einhasad-vue/datatable-vue

[![npm version](https://img.shields.io/npm/v/@einhasad-vue/datatable-vue.svg?style=flat-square)](https://www.npmjs.com/package/@einhasad-vue/datatable-vue)
[![CI](https://img.shields.io/github/actions/workflow/status/einhasad/vue-datatable/ci.yml?branch=main&style=flat-square&label=CI)](https://github.com/einhasad/vue-datatable/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg?style=flat-square)](LICENSE)
[![Vue peer range](https://img.shields.io/npm/dependency-version/@einhasad-vue/datatable-vue/peer/vue?style=flat-square&label=vue)](package.json)
[![Bundle size](https://img.shields.io/bundlephobia/minzip/@einhasad-vue/datatable-vue?style=flat-square&label=min%2Bgzip)](https://bundlephobia.com/package/@einhasad-vue/datatable-vue)
[![TypeScript](https://img.shields.io/badge/typescript-strict-3178c6.svg?style=flat-square)](https://www.typescriptlang.org/)

A flexible, framework-agnostic data table for Vue 3. Pluggable **data providers** (array, callback for any HTTP client, Elasticsearch, custom), pluggable **state persistence** (URL query, URL hash, localStorage, in-memory), **two pagination modes** (cursor / load-more and numbered pages), and a **slot-driven** rendering layer you can replace piece by piece.

**[Documentation and live demos](https://einhasad.github.io/vue-datatable/)** · [Changelog](CHANGELOG.md)

No runtime dependencies: Vue is the only peer dependency (supported range: `peerDependencies` in [package.json](package.json)). The size badge above is measured from the published package.

```bash
npm install @einhasad-vue/datatable-vue
```

```ts
// main.ts
import '@einhasad-vue/datatable-vue/grid-default-styles.css'
```

---

## Contents

- [Why this lib](#why-this-lib)
- [Quick start](#quick-start)
- [Data providers](#data-providers)
- [Cursor (keyset) pagination](#cursor-keyset-pagination)
- [Infinite scroll](#infinite-scroll)
- [State providers](#state-providers)
- [Grid API](#grid-api)
- [Columns](#columns)
- [Rendering HTML (security)](#rendering-html-security)
- [Expandable rows](#expandable-rows)
- [Row selection](#row-selection)
- [Accessibility](#accessibility)
- [Test hooks](#test-hooks)
- [API surface](#api-surface)
- [Styles](#styles)
- [TypeScript](#typescript)
- [Contributing](#contributing)

## Why this lib

A grid is three separate concerns: **how data is fetched**, **how state is persisted**, and **how rows are rendered**. This library lets you compose them independently:

- **DataProvider**: Array, Callback (any HTTP client), Elasticsearch, or your own class. The grid never sees fetch logic.
- **StateProvider**: InMemory, QueryParams (URL), LocalStorage, or Hash. The grid never sees storage.
- **Slots and components**: replace `#toolbar`, `#search`, `#table`, `#searchRow`, `#headerCell`, `#row`, `#expandedRow`, `#empty`, `#loader`, `#overlay`, `#error` or `#pagination`. The grid is a default renderer, not the only one.

If the defaults work for you, you ship in a few lines. If you need another UI kit or custom Elasticsearch queries, the same primitives compose into your own wrapper (see the [Customizing example](https://einhasad.github.io/vue-datatable/#customizing)).

## Quick start

The smallest working example: an in-memory array and column definitions. `ArrayDataProvider` keeps its filters and sort in an `InMemoryStateProvider` by default, so the `email` column gets a filter input above the rows.

```vue
<template>
  <Grid :data-provider="provider" :columns="columns" />
</template>

<script setup lang="ts">
import { Grid, ArrayDataProvider, type Column } from '@einhasad-vue/datatable-vue'

interface User { id: number; name: string; email: string }

const provider = new ArrayDataProvider<User>({
  items: [
    { id: 1, name: 'Alice', email: 'alice@example.com' },
    { id: 2, name: 'Bob',   email: 'bob@example.com' }
  ]
})

const columns: Column<User>[] = [
  { key: 'id',    label: 'ID',    sort: 'id' },
  { key: 'name',  label: 'Name',  sort: 'name' },
  { key: 'email', label: 'Email', filter: { name: 'email', type: 'text' } }
]
</script>
```

Text filters apply when the input is committed (Enter or leaving the field).

Add numbered pages by enabling offset pagination on the provider and passing `<PagePagination>` into the `#pagination` slot:

```vue
<template>
  <Grid :data-provider="provider" :columns="columns">
    <template #pagination="{ pagination, setPage }">
      <PagePagination
        :current-page="pagination.currentPage"
        :total-pages="pagination.totalPages"
        :total-items="pagination.totalItems"
        :items-per-page="pagination.pageSize"
        :show-summary="true"
        @page-change="setPage"
      />
    </template>
  </Grid>
</template>

<script setup lang="ts">
import { Grid, ArrayDataProvider, PagePagination, type Column } from '@einhasad-vue/datatable-vue'

interface Row { id: number; name: string }

const rows: Row[] = Array.from({ length: 95 }, (_, i) => ({ id: i + 1, name: `Row ${i + 1}` }))

const provider = new ArrayDataProvider<Row>({ items: rows })
provider.setOffsetPagination({ page: 1, pageSize: 20 })

const columns: Column<Row>[] = [
  { key: 'id', label: 'ID', sort: 'id' },
  { key: 'name', label: 'Name', filter: { name: 'name', type: 'text' } }
]
</script>
```

The `#pagination` slot renders when the provider has offset pagination (`getOffsetPagination()` returns a state) or keyset pagination (`getKeysetPagination()` returns one, see [Cursor (keyset) pagination](#cursor-keyset-pagination)).

## Data providers

| Provider | Use when |
|----------|----------|
| `ArrayDataProvider` | You already have the data (in-memory array). Sorts, filters and paginates client-side. |
| `CallbackDataProvider` | You fetch from an API. Pass a `loadFn` that uses `fetch`, axios or anything else; the grid stays HTTP-client agnostic. |
| `ElasticSearchDataProvider` | You query Elasticsearch directly. Ships `DefaultElasticResponseAdapter`. |
| Custom | Implement the `DataProvider<T>` interface. |

Every built-in provider defaults to a new `InMemoryStateProvider` when you don't pass `stateProvider`. Refreshing data is always `await provider.refresh()`; the Grid component does not expose a `refresh()` method. `provider.refresh({ silent: true })` reloads in the background, see [Silent refresh](#silent-refresh).

### ArrayDataProvider

- **Filtering**: every key in the state provider is a filter on the item field of the same name (the column's `filter.name`). Matching is a **case-insensitive substring** test on `String(value)`: the filter `active` also matches `Inactive`. A multi-value filter (`['active', 'pending']`) matches when any of its values matches. Items whose field is `null`/`undefined` don't match an active filter. For exact matches, use a `CallbackDataProvider` or a custom provider.
- **Reserved key**: `page` is reserved. The Grid stores the current page there, and it is never treated as a filter.
- **Sorting**: strings with `localeCompare`, numbers numerically, everything else as strings. A sort stored in the state provider (from the URL or localStorage) applies on first render.
- **Pagination**: totals count only the rows that match the filters. An out-of-range page is clamped to the last page.
- `setAllItems(items)` replaces the whole dataset. `getAllItems()` returns it.
- `setRows(rows)` replaces only the **currently displayed** rows inside the dataset (displayed rows left out of `rows` are removed) and keeps the rows on other pages. Use it to attach children after an `@expand` event.

### CallbackDataProvider

```ts
import { CallbackDataProvider } from '@einhasad-vue/datatable-vue'

interface User { id: number; name: string }

const provider = new CallbackDataProvider<User>({
  loadFn: async ({ sortField, sortOrder, searchParams }, _keyset, offset) => {
    const query = new URLSearchParams({ page: String(offset?.page ?? 1) })
    for (const [name, value] of Object.entries(searchParams ?? {})) {
      for (const entry of Array.isArray(value) ? value : [value]) query.append(name, entry)
    }
    if (sortField && sortOrder) query.set('sort', sortOrder === 'desc' ? `-${sortField}` : sortField)
    const res = await fetch(`/api/users?${query.toString()}`)
    const body = (await res.json()) as { data: User[]; total: number }
    return { items: body.data, pagination: { totalItems: body.total } }
  },
  offsetPaginationFn: () => {}
})
provider.setOffsetPagination({ page: 1, pageSize: 20 })
```

Then use `<Grid :data-provider="provider" :columns="columns" />`.

Contract:

```ts
type CallbackLoadFn<T> = (
  options: LoadOptions,                              // { sortField?: string; sortOrder: 'asc' | 'desc' | null; searchParams?: Record<string, string | string[]>; params?: Record<string, unknown> }
  keysetPagination: KeysetPaginationState | null,
  offsetPagination: OffsetPaginationState | null
) => Promise<LoadResult<T>>                          // { items: T[]; pagination?: Partial<PaginationInfo>; keyset?: KeysetPosition }
```

- `load()` / `refresh()` pass the current sort and the non-empty filters of the state provider as `searchParams` (the reserved `page` key is left out; `searchParams` is omitted when there are no filters). A filter with several values arrives as a `string[]`, a filter with one value as a `string`. An explicit `load(options)` is passed through unchanged.
- The returned `pagination` (`currentPage`, `pageSize`, `totalItems`, `totalPages`) updates the offset pagination state, so the pager renders. This requires `offsetPaginationFn` in the config.
- The returned `keyset` (`{ cursor, hasNextPage }`) updates the keyset pagination state, so the next load receives that cursor. This requires `keysetPaginationFn` in the config; the function is not called for it.
- Pagination is opt-in. Without `offsetPaginationFn`, `setOffsetPagination()` / `getOffsetPagination()` throw. Without `keysetPaginationFn`, `setKeysetPagination()` / `getKeysetPagination()` throw. The cursor state changes through a returned `keyset` or `setKeysetPagination()`.
- Optional `sortFn(sort)` is called on sort changes. Optional `stateProvider` holds filters and sort (default: `new InMemoryStateProvider()`).
- Only the latest `load()` updates items, pagination, the error and the loading flag. A load that a newer one has superseded still settles its own promise: it resolves with the result of its own request, which the provider does not show, or rejects with its own failure, which `getError()` does not report. Code that needs what the provider shows reads `getCurrentItems()` and `isLoading()`, not the value its `load()` resolved with.
- `getError()` returns the failure of the latest load, or `null`. It is reactive, stays while the next load runs and becomes `null` when a load succeeds. The promise of `load()` / `refresh()` still rejects. The Grid shows it in the [`#error` slot](#load-errors).

#### REST envelope, base params and dedupe

```ts
import { CallbackDataProvider } from '@einhasad-vue/datatable-vue'

interface User { id: number; name: string }
interface UserList { data: User[]; meta: { total: number; pages: number } }

const provider = new CallbackDataProvider<User, UserList>({
  params: { expand: 'roles' },
  dedupe: 'tick',
  loadFn: async ({ params }, _keyset, offset) => {
    const query = new URLSearchParams({ ...(params as Record<string, string>), page: String(offset?.page ?? 1) })
    const res = await fetch(`/api/users?${query.toString()}`)
    return (await res.json()) as UserList
  },
  responseAdapter: (body) => ({
    items: body.data,
    pagination: { totalItems: body.meta.total, totalPages: body.meta.pages }
  }),
  offsetPaginationFn: () => {}
})
provider.setOffsetPagination({ page: 1, pageSize: 20 })

provider.setParams({ expand: 'roles,team' })
await provider.refresh()
```

| Config | Meaning |
|--------|---------|
| `responseAdapter(response)` | Maps what `loadFn` resolves to (the second type argument, here `UserList`) to `{ items, pagination? }`. Without it `loadFn` must resolve to a `LoadResult`: TypeScript asks for the adapter as soon as `loadFn` resolves to another shape, and at runtime a result without an `items` array rejects the load with an error that says so and leaves the rows as they were. When the adapter throws, the load rejects. |
| `params` | Base params that are not filters (a fixed scope, `expand`, a parent id). `loadFn` receives a copy as `options.params` on every `load()` / `refresh()`; the key is left out when there are none. |
| `dedupe` | `'tick'`: identical loads started in the same tick share one `loadFn` call (for example the Grid's first load and a `provider.refresh()` of your own in `onMounted`). `'in-flight'`: a load identical to the one still pending returns that pending promise. Off by default. |

- `setParams(params)` replaces the base params and `getParams()` returns a copy. `setParams()` does not reload; call `refresh()`.
- Loads are identical when sort, filters, params and both pagination states are equal. A load that another load has superseded is never shared.
- A reload in a later tick, while the same load is still pending: with `'tick'` (and without `dedupe`) it calls `loadFn` again and the new request supersedes the pending one. With `'in-flight'` it sends nothing and returns the pending promise, so a `refresh()` right after you changed data on the server can get the response of a request that was sent before the change. Use `'tick'` when a reload must always reach the server (a refresh button, a reload after a save).
- A shared load returns the same promise, so one failure rejects every caller.

#### toQueryParams

`toQueryParams(stateProvider, options?)` returns the filters and the sort of a state provider as flat request params, for a `loadFn`, an export download or a link that must send what the grid shows:

```ts
import { InMemoryStateProvider, toQueryParams } from '@einhasad-vue/datatable-vue'

const stateProvider = new InMemoryStateProvider()
stateProvider.setFilter('status', ['open', 'held'])
stateProvider.setFilter('q', 'lamp')
stateProvider.setSort('name', 'desc')

toQueryParams(stateProvider)
// { status: ['open', 'held'], q: 'lamp', sort: '-name' }
toQueryParams(stateProvider, { exclude: ['q', 'sort'] })
// { status: ['open', 'held'] }
toQueryParams(stateProvider, { sortFormat: 'field-order' })
// { status: ['open', 'held'], q: 'lamp', sort: 'name', order: 'desc' }
toQueryParams(stateProvider, { sortFormat: (sort) => ({ orderBy: `${sort.field}:${sort.order}` }) })
// { status: ['open', 'held'], q: 'lamp', orderBy: 'name:desc' }
```

- Empty filters and the reserved `page` key are never included; take the page from the pagination state (`offset.page` in `loadFn`).
- `exclude` lists filter names to leave out; `'sort'` also leaves out the sort. Every other value of the state provider counts as a filter, so name what must not be sent, for example the page cursor of a composite aggregation: `exclude: ['after-by_part']`.
- `sortFormat`: `'signed'` (default) writes `sort=-name` for descending and `sort=name` for ascending, `'field-order'` writes `sort=name` and `order=desc`, a function receives `{ field, order }` and returns the params to merge. The sort params win over a filter of the same name.
- A multi-value filter stays a `string[]`; the returned arrays are copies.

### ElasticSearchDataProvider

```ts
import { ElasticSearchDataProvider } from '@einhasad-vue/datatable-vue'

interface Product { sku: string; title: string; status: string }

const provider = new ElasticSearchDataProvider<Product>({
  url: '/es/products/_search',
  pageSize: 20,
  alwaysFilters: [{ term: { deleted: false } }],
  clauses: {
    status: ElasticSearchDataProvider.termClause('status'),
    title: (value) => ({ match: { title: value } }),
    created: (value) => {
      const [gte, lte] = String(value).split(',')
      return gte && lte ? { range: { created: { gte, lte } } } : null
    }
  }
})
```

The provider POSTs the generated query body (`query`, `from`/`size`, `sort`, `post_filter`, `aggs`, `_source`, `track_total_hits`) to `url` with `fetch`. Pass `httpClient: (url, body) => Promise<unknown>` to use your own client and `responseAdapter` when your backend wraps the Elasticsearch response: a function `(raw) => ElasticResponse`, as on `CallbackDataProvider` (`responseAdapter: (raw) => (raw as { result: ElasticResponse<User> }).result`), or an object with an `adapt(raw)` method (an `ElasticResponseAdapter`, for example a class). When it throws, the load rejects. Passing `router` without `stateProvider` creates a `QueryParamsStateProvider` with prefix `search`.

Filters of the state provider become query clauses through `clauses`:

- A filter that has a value (from a column `filter`, `useFilterField` or the URL) and a clause builder under its name adds one clause to every request. The builder receives the value, a `string` or a `string[]` for a multi-value filter, and returns the clause; `null` or `undefined` adds none. It is not called for an empty filter. A filter without a builder is not sent.
- `provider.registerClause(name, builder)` and `provider.unregisterClause(name)` add and remove a builder later, for example from a filter component in `onMounted` / `onBeforeUnmount`. A builder registered under an existing name replaces it.
- `ElasticSearchDataProvider.termClause(field)` is a ready builder for exact matches: `{ term }` for one value, `{ terms }` for several.
- `alwaysFilters` are clauses for every request, placed before the filter clauses (a tenant, a status restriction).
- `filtersIn: 'post_filter'` (default) sends them as `post_filter: { bool: { must: [...] } }`, after a post filter you set with `setPostFilter()`. Aggregations are not filtered by a post filter in Elasticsearch, so the provider wraps every non-`global` aggregation in a `filter` aggregation with the same clauses, as it does for `setPostFilter()`.
- `filtersIn: 'query'` puts them in the query: `{ bool: { filter: [...] } }`, with the query of `defaultQuery` / `setElasticQuery()` kept in `bool.must`. Use it when the grid renders aggregation buckets (a `composite` aggregation), which a post filter does not reach.
- `beforeLoad(provider)` runs at the start of every load, a silent refresh included, before the request body is built: rebuild what depends on the current state there, for example `provider.setAggregations(...)`. When it throws, the load rejects and no request is sent. It does not run for `getRequestBody()`.

Without `clauses` and `alwaysFilters` nothing is derived from the state: build the query yourself with `setElasticQuery()` / `setPostFilter()` and the static helpers (`buildMatchQuery`, `buildMultiMatchQuery`, `buildBoolQuery`, `buildTermQuery`, `buildRangeQuery`, `buildTermsAggregation`, `buildDateHistogramAggregation`). Other methods: `setFrom()`, `getTotalHits()`, `setAggregations()`, `getAggregationConfig()`, `getAggregations()` (the aggregations of the last response), `getAggregation(name)` (one of them, without the `filter` wrapper a post filter adds) and `getRequestBody()` (the request body built from the current state, clauses and cursors included, for an export). `getRequestBody()` only reads: it does not run `beforeLoad` and does not drop a composite cursor that the next load would drop, so call it after the load it should match, or run your `beforeLoad` function yourself first. `getAggregations()` and `getAggregation()` are reactive.

#### Pages of a composite aggregation

A `composite` aggregation returns its buckets in pages: every response carries an `after_key`, and the next request sends it as `composite.after`. List the aggregation in `compositeCursors` and the provider does that:

```vue
<template>
  <Grid :data-provider="provider" :columns="columns" row-key-field="part">
    <template #pagination>
      <button type="button" :disabled="!position?.hasPreviousPage" @click="provider.firstCompositePage()">First page</button>
      <button type="button" :disabled="!position?.hasNextPage || provider.isLoading()" @click="provider.nextCompositePage()">Next</button>
    </template>
  </Grid>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { ElasticSearchDataProvider, Grid, type Column } from '@einhasad-vue/datatable-vue'

interface PartTotal { part: string; quantity: number }
interface PartBucket { key: { part: string }; quantity: { value: number } }

const provider = new ElasticSearchDataProvider<PartTotal>({
  url: '/es/order-lines/_search',
  pageSize: 0,
  filtersIn: 'query',
  clauses: { status: ElasticSearchDataProvider.termClause('status') },
  aggregations: {
    by_part: {
      composite: { size: 50, sources: [{ part: { terms: { field: 'part' } } }] },
      aggs: { quantity: { sum: { field: 'quantity' } } }
    }
  },
  compositeCursors: ['by_part'],
  rows: response =>
    (ElasticSearchDataProvider.aggregation<{ buckets: PartBucket[] }>(response, 'by_part')?.buckets ?? [])
      .map(bucket => ({ part: bucket.key.part, quantity: bucket.quantity.value }))
})

const position = computed(() => provider.getCompositePagination())

const columns: Column<PartTotal>[] = [
  { key: 'part', label: 'Part' },
  { key: 'quantity', label: 'Quantity' }
]
</script>
```

- **The cursor lives in the state provider**, as JSON under the key `after-<aggregation>`, so with `QueryParamsStateProvider` it is in the URL (`search-after-by_part=...`) and a reload or a shared link opens the same page. The provider adds it to the request as `composite.after`; the aggregation config you pass stays as it is, and an `after` you put there is not sent.
- **The cursor is a state value, like a filter.** `stateProvider.getAllFilters()` returns it and `toQueryParams(stateProvider)` includes it; pass `exclude: ['after-by_part']` for an export or a link that must not carry the page. `ResetButton` reports `hasActiveFilters` while a cursor is set, and its reset (like `stateProvider.clear()`) drops the cursor and opens the first page. The clause builders are never called for it.
- `getCompositePagination(name?)` returns `{ after, next, hasNextPage, hasPreviousPage }` for an aggregation of `compositeCursors` (the first one when you pass no name), else `null`. `after` is the cursor of the requested page, `next` the `after_key` of the last response. `hasNextPage` is true when that response has an `after_key` and as many buckets as `composite.size` (10, the Elasticsearch default, when the aggregation sets no size). It is reactive.
- `nextCompositePage(name?)` stores `next` as the cursor and loads. It does nothing while a load runs and on the last page. `firstCompositePage(name?)` drops the cursor and loads the first page. Both return a promise that never rejects: a failure is in `getError()` and in the Grid's `#error` slot. A composite aggregation cannot page backwards, so there is no "previous".
- **A filter or sort change starts from the first page.** When a load finds other filters or another sort in the state provider than the load before it, with the same cursor, it drops the cursor. The `page` key does not count. Two cases keep the cursor: loads before the first response arrived (filters that set their defaults next to a cursor from the URL), and a cursor that changed together with the filters (the state provider followed the URL).
- **Rows from buckets.** By default the rows are the `_source` of the hits. `rows: (response) => T[]` builds them from the response instead, here from the buckets; `load()` resolves with these rows too. `ElasticSearchDataProvider.aggregation(response, name)` reads one aggregation of a response without the `filter` wrapper a post filter adds. With `pageSize: 0` the request asks for no hits (`size: 0`) and `getOffsetPagination()` reports `totalPages: 0`.
- **One request per page.** Inside a Grid a cursor change is a state change, so the Grid reloads too. With `compositeCursors` set, requests with the same body that start in the same tick are sent once. Without it every `load()` sends its request, as before.
- Several aggregations can page side by side: `compositeCursors: ['by_part', 'by_owner']`, each with its own cursor. A filter or sort change drops all of them.
- Use `filtersIn: 'query'` (or your own query) for filters that must narrow the buckets. With the default `post_filter` the provider wraps the aggregation in a `filter` aggregation; paging works the same, and `aggregation(response, name)` and `getAggregation(name)` return the inner result. They remove only the wrapper the provider added to that request: an aggregation it did not wrap (no post filter, a `global` aggregation, a `filter` aggregation of your own) comes back whole, whatever its name. For a response the provider did not load, `aggregation()` goes by the shape and removes a filter bucket: `doc_count` next to an object under the aggregation's own name.

- Only the latest `load()` updates rows, total, aggregations, the error and the loading flag. As with `CallbackDataProvider`, the promise of a superseded `load()` settles with the outcome of its own request, which the provider does not show.
- `getError()` returns the failure of the latest load or `null`, like `CallbackDataProvider`.
- `refresh()` keeps the current rows until the response arrives, so `loader-mode="overlay"` and the `#error` slot have rows to show. A failed refresh leaves them in place.
- The total is reactive: `getOffsetPagination()` (`totalItems`, `totalPages`) and `getTotalHits()` update when a response arrives, so a pager in `#pagination` shows after the first load.
- `defaultSort` is the sort of a grid without one. It is written into the state provider only when that holds no sort; a sort restored from the URL or `localStorage` wins.

### Custom providers

Implement every method of `DataProvider<T>`: `load`, `refresh` (it may honour the optional `{ silent: true }` argument), `isLoading`, `getCurrentItems`, `setSort`, `getSort`, `getStateProvider`, `setKeysetPagination`, `getKeysetPagination`, `setOffsetPagination`, `getOffsetPagination`, `setRows`. `getStateProvider(key?: string)` returns a `StateProvider`, never `null`: a provider without persistence returns an `InMemoryStateProvider` it keeps in a field (the Grid calls it with `'default'`). `loadMore(): Promise<void>` is optional: when a provider has it, `loadMore` of the `#pagination` slot calls it to append the next page (reject when the page fails) instead of calling `refresh()` or going to the next page number. The Grid emits `loaded` after it when `getCurrentItems()` returns another array or more rows than before, so resolve without touching the rows when there is nothing to do. `retry(): Promise<void>` is optional as well: when a provider has it, `retry` of the `#error` slot calls it instead of `refresh()`, so it can repeat just the load that failed last (resolve when none has failed, reject when it fails again); `loaded` follows the same rule and a rejection is emitted as `@error`. `getError(): Error | null` is optional: when a provider has it, the Grid's `#error` slot shows what it returns and nothing else (return a reactive value, `null` for no error), so record the failure of every load there, the loads the Grid starts included, and return `null` again once a load or a silent refresh succeeds. `ArrayDataProvider` has none because its loads cannot fail. Return reactive values (refs) from `isLoading`, `getCurrentItems`, `getSort` and `getOffsetPagination` so the Grid re-renders. A pagination method your source doesn't support may throw; the Grid treats a throwing `getOffsetPagination()` as "no pager".

## Cursor (keyset) pagination

Keyset pagination uses the last loaded item as a cursor. With `CallbackDataProvider`, enable it with `keysetPaginationFn`, read the cursor in `loadFn` and return the next one as `keyset: { cursor, hasNextPage }`. The provider stores it as its keyset state, for the latest load only, so a late response of a superseded request cannot overwrite the cursor. The `#pagination` slot of the Grid gives you what a "load more" control needs:

```vue
<template>
  <Grid :data-provider="provider" :columns="columns" loader-mode="overlay">
    <template #pagination="{ hasMore, loadMore, loading }">
      <button v-if="hasMore" type="button" :disabled="loading" @click="loadMore">Load more</button>
    </template>
  </Grid>
</template>

<script setup lang="ts">
import { Grid, CallbackDataProvider, type Column } from '@einhasad-vue/datatable-vue'

interface Product { id: number; name: string }

const pageSize = 20
let loaded: Product[] = []

async function fetchAfter(lastId: number | null, limit: number): Promise<Product[]> {
  const res = await fetch(`/api/products?after=${lastId ?? ''}&limit=${limit}`)
  return (await res.json()) as Product[]
}

const provider = new CallbackDataProvider<Product>({
  loadFn: async (_options, keyset) => {
    const lastId = (keyset?.cursor?.[0] as number | undefined) ?? null
    const fetched = await fetchAfter(lastId, pageSize + 1)
    const page = fetched.slice(0, pageSize)
    loaded = lastId === null ? page : [...loaded, ...page]
    return {
      items: loaded,
      keyset: {
        cursor: page.length > 0 ? [page[page.length - 1].id] : keyset?.cursor ?? null,
        hasNextPage: fetched.length > pageSize
      }
    }
  },
  keysetPaginationFn: () => {}
})
provider.setKeysetPagination({ cursor: null, pageSize, hasNextPage: false })

const columns: Column<Product>[] = [
  { key: 'id', label: 'ID' },
  { key: 'name', label: 'Name' }
]
</script>
```

When the sort or a filter changes (from the grid, the state provider or the URL), the Grid sets the keyset `cursor` back to `null` before it reloads, like it goes back to page 1 with numbered pages. `pageSize` and `hasNextPage` are kept and `keysetPaginationFn` is called with the reset state. A `loadFn` that accumulates rows, like the one above, starts its list again when it sees a `null` cursor.

The slot is rendered when the provider has keyset pagination (`getKeysetPagination()` returns a state), offset pagination, or both. Its props:

| Slot prop | Meaning |
|-----------|---------|
| `keyset` | The provider's `KeysetPaginationState` (`cursor`, `pageSize`, `hasNextPage`), or `null` for a provider without keyset pagination. Read again after every load. |
| `hasMore` | `keyset.hasNextPage`; for an offset-only provider, whether a page follows the current one. |
| `loadMore()` | Loads the next page through the Grid: with keyset pagination it reloads with the stored cursor (your `loadFn` appends, as above), with offset pagination it goes to the next page. A provider with its own `loadMore()`, like the one `useInfiniteScroll` returns, is asked to append the page instead; the Grid then emits `loaded` only when the rows changed, not for a call that did nothing (the page is already on its way, or a failed page waits for `retry()`). Does nothing while a load runs or when `hasMore` is false. Its promise never rejects; a failed page emits `@error` and can be tried again. |
| `loading` | The provider is loading. |
| `pagination`, `setPage` | As for numbered pages. For a keyset-only provider `pagination` is `{ currentPage: 1, totalPages: 0, totalItems: 0, pageSize }`, so a `PagePagination` bound to it renders nothing. |

`loader-mode="overlay"` keeps the loaded rows on screen while the next page loads.

When your `loadFn` returns one page per load instead of the whole list, let [`useInfiniteScroll`](#infinite-scroll) accumulate the pages.

## Infinite scroll

`useInfiniteScroll(provider, options)` accumulates the pages of a provider that serves one page per load. It returns a `dataProvider` for the Grid that holds every row loaded so far, and what a `ScrollPagination` or a "load more" button needs:

```vue
<template>
  <div ref="box" class="scroll-box">
    <Grid :data-provider="dataProvider" :columns="columns" loader-mode="overlay" sticky-header />
    <ScrollPagination root="auto" :pagination="pagination" :loading="loading || loadingMore" @load-more="loadMore" />
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { CallbackDataProvider, Grid, ScrollPagination, useInfiniteScroll, useScrollAnchor, type Column } from '@einhasad-vue/datatable-vue'
import '@einhasad-vue/datatable-vue/style.css'

interface Product { id: number; name: string }

const pageSize = 50

const provider = new CallbackDataProvider<Product>({
  loadFn: async (_options, _keyset, offset) => {
    const res = await fetch(`/api/products?page=${offset?.page ?? 1}&limit=${pageSize}`)
    const body = (await res.json()) as { data: Product[]; total: number }
    return { items: body.data, pagination: { totalItems: body.total } }
  },
  offsetPaginationFn: () => {}
})

const { dataProvider, items, pagination, loading, loadingMore, loadMore } = useInfiniteScroll(provider, {
  mode: 'offset',
  pageSize,
  silentRefresh: 'loaded-pages',
  rowKey: (product) => product.id
})

const box = ref<HTMLElement | null>(null)
useScrollAnchor(box, { rows: items, resetOn: loading })

const columns: Column<Product>[] = [
  { key: 'id', label: 'ID' },
  { key: 'name', label: 'Name' }
]
</script>

<style scoped>
.scroll-box { max-height: 480px; overflow-y: auto; overscroll-behavior: contain; }
</style>
```

| Option | Meaning |
|--------|---------|
| `mode` | `'offset'`: the composable asks for page 1, 2, 3 through `setOffsetPagination()` of the source provider. `'keyset'`: it passes the cursor of the next page through `setKeysetPagination()`. |
| `pageSize` | Rows per request. |
| `bufferSize` | Most rows kept in `items`, and so in the DOM. When more are loaded, the oldest leave from the top and `loadEarlier()` brings them back, without a request. Raised to `pageSize` when smaller. Default: no limit. Every loaded row stays in memory; a memory bound is not yet supported. |
| `silentRefresh` | What `dataProvider.refresh({ silent: true })` reads again. `'first-page'` (default): page 1 replaces the list. `'loaded-pages'`: every loaded page is fetched again and the list is replaced at once, see below. |
| `rowKey` | `(row) => PropertyKey`. When set, a page leaves out the rows whose key is already in the list (offset paging shifts rows into the next page when rows are inserted), and `dropped` counts them. A page that brings only such rows is followed by the next page instead of ending the list. |

| Returns | Meaning |
|---------|---------|
| `dataProvider` | Pass it to `<Grid :data-provider>` instead of the source provider. |
| `items` | The accumulated rows (a computed), at most `bufferSize`. |
| `hasMore`, `hasEarlier` | Rows follow below / were dropped above (computeds). |
| `loadMore()` | Appends the next page. Does nothing while a load runs, when `hasMore` is false, and after a failed page until `retry()`. |
| `loadEarlier()` | Shows the previous `pageSize` rows that `bufferSize` dropped. |
| `reload()` | Starts over with the first page. |
| `loading`, `loadingMore` | The first page is loading / a next page is loading (computeds). |
| `error`, `retry()` | The failure of the last load (`null` after one that succeeded) and a function that repeats that load. |
| `skipped` | How many loaded rows above `items` the buffer has dropped (a computed). |
| `dropped` | How many rows `rowKey` left out as already loaded since the list started over (a computed; always 0 without `rowKey`). |
| `pagination` | `{ hasMore(), hasEarlier() }` for `<ScrollPagination :pagination>`. |

`loadMore()`, `loadEarlier()`, `reload()` and `retry()` never reject.

- **The Grid drives the first page.** It loads on mount and starts over when the sort or a filter changes; `dataProvider.refresh()` and `reload()` start over too. Use `loader-mode="overlay"` for an infinite list: with the default `'replace'` the loading row replaces every row during a sort or filter change, the box collapses to one row and the scroll position is lost.
- **Silent refresh.** `dataProvider.refresh({ silent: true })` reads in the background, without `loading`. It does nothing while a page is loading, and a load that starts while it is out (`loadMore()`, a sort, `reload()`) wins: the silent result is dropped.
  - `silentRefresh: 'first-page'` (default) replaces the list with page 1. A list of several pages becomes one page long, the box shrinks and the sentinel loads pages 2, 3, … again one after another; the rows below the view are gone until then. A failure is not reported: the rows stay and `error` stays `null`.
  - `silentRefresh: 'loaded-pages'` fetches pages 1 to the last loaded one again and replaces the list in one step, so the box keeps its length and the rows around the view stay. In offset mode the pages are requested in parallel. In keyset mode the cursor of a page comes from the page before, so they are requested one after another from a `null` cursor, and the list ends early when the server has fewer pages now. The window of a `bufferSize` list stays where it was. A failure keeps the rows, sets `error` (and the Grid's `#error`), and `loadMore()` waits for `retry()`, which runs the refresh again. With `rowKey`, a row that moved from one page into the next is kept once.
- **Rows stay while more load.** During `loadMore()` the Grid is not loading (`dataProvider.isLoading()` is `false`), so no loading row replaces the list; show `loadingMore` yourself or pass it to `ScrollPagination`.
- **`mode: 'offset'`** needs offset pagination on the source provider (`offsetPaginationFn` for `CallbackDataProvider`). The list ends at the last page when the provider knows the total (`pagination.totalItems` or `totalPages` from `loadFn`; `ArrayDataProvider` and `ElasticSearchDataProvider` know it), otherwise when a page has fewer than `pageSize` rows.
- **`mode: 'keyset'`** needs keyset pagination (`keysetPaginationFn`). `loadFn` returns one page, the rows after `keyset.cursor` or the first page for `null`, and the next position as `keyset: { cursor, hasNextPage }`. A provider that stores the cursor with `setKeysetPagination()` during the load works too.
- **Failures.** A failed page keeps the rows and sets `error`. `loadMore()` then waits for `retry()`, so a sentinel that is still in view does not repeat a failing request. The Grid's `#error` slot shows the same error, and its `retry` does what `retry()` of the composable does: it asks for the failed page again and keeps the loaded rows, or starts over when it was the first page that failed.
- **`bufferSize` and the scroll position.** When rows leave from the top (`bufferSize`), come back (`loadEarlier()`) or are replaced (a silent refresh), the rows in view can jump. Chrome and Firefox keep them in place themselves with CSS scroll anchoring (`overflow-anchor`); Safari does not support it. `useScrollAnchor` does the same in every browser, see [Keeping the scroll position](#keeping-the-scroll-position).
- **A `loadFn` that reads the list.** When the source's `loadFn` uses what `useInfiniteScroll` returned (`list.items.value`, to hand back the row objects it already has, say), TypeScript cannot infer either of the two: `list` gets its type from `source` and `source` from its `loadFn` (TS7022 and TS7023; `vue-tsc` may stop with "Debug Failure" instead). Give the list its type: `const list: UseInfiniteScrollReturn<Row> = useInfiniteScroll(source, { mode: 'keyset', pageSize })`.
- **Hands off the source provider.** The composable sets its page or cursor before every load; do not call `load()`, `setOffsetPagination()` or `setKeysetPagination()` on it yourself. Sort, filters and the state provider are shared: `dataProvider.getStateProvider()` is the source provider's.
- The returned `dataProvider` reports keyset pagination (`{ cursor: null, pageSize, hasNextPage }`) and no numbered pages, so the Grid's `#pagination` slot renders and its `hasMore` and `loadMore` work; `setOffsetPagination()` and `setKeysetPagination()` on it throw. `dataProvider.setRows(rows)` replaces the rows of `items` and keeps the rows the buffer holds outside them.
- It uses no lifecycle hooks and no browser API, so it can be created outside `setup()` and during SSR.

A "load more" button in the Grid's slot, with a cursor API:

```vue
<template>
  <Grid :data-provider="dataProvider" :columns="columns">
    <template #pagination="{ hasMore, loadMore }">
      <button v-if="hasMore" type="button" :disabled="loadingMore" @click="loadMore">Load more</button>
    </template>
  </Grid>
</template>

<script setup lang="ts">
import { CallbackDataProvider, Grid, useInfiniteScroll, type Column } from '@einhasad-vue/datatable-vue'

interface Product { id: number; name: string }

const pageSize = 20

const provider = new CallbackDataProvider<Product>({
  loadFn: async (_options, keyset) => {
    const after = (keyset?.cursor?.[0] as string | undefined) ?? ''
    const res = await fetch(`/api/products?after=${after}&limit=${pageSize}`)
    const body = (await res.json()) as { data: Product[]; next: string | null }
    return { items: body.data, keyset: { cursor: body.next === null ? null : [body.next], hasNextPage: body.next !== null } }
  },
  keysetPaginationFn: () => {}
})

const { dataProvider, loadingMore } = useInfiniteScroll(provider, { mode: 'keyset', pageSize })

const columns: Column<Product>[] = [
  { key: 'id', label: 'ID' },
  { key: 'name', label: 'Name' }
]
</script>
```

`ScrollPagination` watches a sentinel element with `IntersectionObserver` (import `@einhasad-vue/datatable-vue/style.css` for the sentinel's size) and asks for the next page when it comes into view. Emits `loadMore` (bottom) and `loadEarlier` (top). Slots: `#loading-text`, `#end-text`. While `loading` is true it does not emit, and it checks the sentinel again when `loading` turns false, so pass it every load that should hold it back (`loading || loadingMore`). Its status element is a polite live region (`role="status"`), so "Loading more..." is announced.

| Prop | Type | Default | Meaning |
|------|------|---------|---------|
| `pagination` | `{ hasMore(): boolean; hasEarlier?(): boolean } \| null` | required | What is left to load. |
| `loading` | `boolean` | `false` | Holds the sentinel back. |
| `position` | `'top' \| 'bottom'` | `'bottom'` | Bottom asks for `loadMore`, top for `loadEarlier`. |
| `root` | `HTMLElement \| 'auto' \| null` | `null` | What the sentinel is observed against. `null`: the viewport. `'auto'`: the nearest ancestor whose `overflow-y` is `auto`, `scroll` or `overlay` (the viewport when there is none), looked up when the sentinel appears. Or the scroll box element itself. |
| `rootMargin` | `string` | `'100px'` | How far ahead of the root's edge the sentinel counts as in view, in `IntersectionObserver` `rootMargin` syntax. |

Inside a scroll box pass `root="auto"` (or the box): with the default `null` the margin extends the viewport, not the box, so the sentinel is reported only once it is visible in the box and the next page starts loading with no lead. The default stays `null` because `'auto'` can pick the wrong element: an ancestor with only `overflow-x: auto` computes `overflow-y: auto` too, and if it does not scroll vertically and is taller than the screen, the sentinel counts as in view while it is off screen and every page loads at once.

### Keeping the scroll position

`useScrollAnchor(box, options)` keeps the first row in view where it is when the rows of a scroll box change. It reads the row and its distance from the top of the box before the DOM updates and scrolls the box back to it after, by the row's `data-row-key` (every `GridTable` row has one), so rows of different heights are fine.

```ts
const box = ref<HTMLElement | null>(null)
const { items, loading } = list
useScrollAnchor(box, { rows: items, resetOn: loading })
```

| Option | Meaning |
|--------|---------|
| `rows` | What the box shows, usually `items` of `useInfiniteScroll`. Every change is anchored: a `bufferSize` trim, `loadEarlier()`, a silent refresh. |
| `resetOn` | Scrolls the box to the top when it turns true and leaves the next change of `rows` unanchored. Pass `loading` of `useInfiniteScroll`, so a sort, a filter or `reload()` starts at the top. |
| `rowSelector` | Elements that count as rows. Default `'[data-row-key]'`. |

It returns `{ capture(), restore(anchor), scrollToTop() }` for changes you anchor yourself. It touches the DOM only in those functions and in watchers, so it is safe during SSR; `capture()` returns `null` while there is no box. A row that is gone after the change (it was trimmed, or a refresh removed it) is not restored, and the browser's own scroll anchoring, where there is one, decides.

## State providers

State (filters, sort, page) is owned by a `StateProvider`, **separate** from the data layer.

| Provider | Persistence |
|----------|-------------|
| `InMemoryStateProvider` *(default in every built-in data provider)* | Memory only; lost on reload. |
| `QueryParamsStateProvider` | URL query string. Shareable links. |
| `LocalStorageStateProvider` | `localStorage`. Survives sessions, not visible in the URL. |
| `HashStateProvider` | URL hash (`#...`). Doesn't touch query params. |

`QueryParamsStateProvider` and `HashStateProvider` take any router with `currentRoute` and `replace()` (`RouterLike`); a vue-router `Router` from `useRouter()` fits without a cast. Create them inside `setup()`:

```vue
<template>
  <Grid :data-provider="provider" :columns="columns" />
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router'
import { Grid, ArrayDataProvider, QueryParamsStateProvider, type Column } from '@einhasad-vue/datatable-vue'

interface User { id: number; name: string; email: string }

const users: User[] = [
  { id: 1, name: 'John', email: 'john@example.com' },
  { id: 2, name: 'Jane', email: 'jane@example.com' }
]

const provider = new ArrayDataProvider<User>({
  items: users,
  stateProvider: new QueryParamsStateProvider({ router: useRouter(), prefix: 'users' })
})

const columns: Column<User>[] = [
  { key: 'name', label: 'Name', sort: 'name', filter: { name: 'name', type: 'text' } },
  { key: 'email', label: 'Email', sort: 'email' }
]
</script>
```

### Multi-value filters

A filter value is a `FilterValue`: a `string`, or a `string[]` for inputs that hold several values (a multi-select, a date range).

```ts
import { InMemoryStateProvider } from '@einhasad-vue/datatable-vue'

const state = new InMemoryStateProvider()
state.setFilter('status', ['active', 'pending'])
state.setFilter('created', ['2026-01-01', '2026-01-31'])

const status = state.getFilter('status')                          // string | string[] | null
export const statuses = status === null ? [] : Array.isArray(status) ? status : [status]
```

- Every built-in state provider stores, returns and persists the whole array; `getFilter()`, `getAllFilters()`, `getValue()`, `getAllValues()` and `state.filters` hold `string | string[]`.
- A filter with **one** value is always a `string`: `setFilter('status', ['active'])` reads back as `'active'`, in memory and after a reload alike (a URL cannot tell the two apart). Treat a string as a list of one, as in the snippet above.
- An empty string, an empty array and an array of empty strings clear the filter. An empty entry inside a longer array is kept, so an open-ended range `['2026-01-01', '']` keeps its positions.
- The arrays you pass in and get back are copies; change a filter only through `setFilter()` / `clearFilter()`.

### Stored formats

These formats are stable; links and saved state from 0.4.x keep loading. A multi-value filter is written as shown in the second column.

| Provider | Format (default prefix `search`, default storage key `grid-state`) | Multi-value filter |
|----------|--------|--------|
| `QueryParamsStateProvider` | `?users-name=John&users-sort=-email&users-page=2`: one `<prefix>-<key>` param per filter, `<prefix>-sort` is the field, prefixed with `-` for descending. | The param is repeated: `?users-status=active&users-status=pending`. |
| `HashStateProvider` | `#users-name=John&users-sort=-email`: the same `<prefix>-<key>=<value>` pairs joined with `&`. Keys and values are `encodeURIComponent`-encoded before the router writes the hash. A malformed `%` sequence is read as literal text instead of throwing. | The pair is repeated: `#users-status=active&users-status=pending`. |
| `LocalStorageStateProvider` | `{"filters":{"name":"John","page":"2"},"sort":{"field":"email","order":"desc"}}` under `storageKey`. Invalid JSON or an unexpected shape is ignored (empty state) and overwritten on the next change. | A JSON array: `{"filters":{"status":["active","pending"]}}`. Entries that are not strings are dropped. |

### URL providers and the router

- The URL providers write with `router.replace()`, so filter and sort changes don't add history entries. Back/forward only has entries to go to if your app pushes them (for example `router.push()` to a new query); when the route changes that way, the providers re-read filters and sort and the grid reloads.
- They follow route changes, including a router that becomes ready after the provider was created.
- Created inside `setup()`, a provider stops watching the route when the component unmounts. Created outside a component, it watches for as long as the router lives.
- **Module-level state**: the library keeps one module-level `WeakMap` of pending locations, keyed by router, so several writes in the same tick (two grids on one router, or a hash provider and a query provider) all land. It is shared by every provider that uses the same router object and is released with the router. For SSR, create one router per request (as vue-router recommends) so requests don't share it.

### Writing a custom state provider

Implement the `StateProvider` interface (`getValue`, `setValue`, `deleteValue`, `getAllValues`, `getFilter`, `setFilter`, `clearFilter`, `getAllFilters`, `getSort`, `setSort`, `clearSort`, `clear`, and a reactive `state: { filters, sort }`). Keep `state` reactive (for example with `reactive()`): the Grid watches it and reloads on filter or sort changes. Filter and value methods take and return `FilterValue` (`string | string[]`): store an array as it is given and return it whole, see [Multi-value filters](#multi-value-filters).

`LocalStorageStateProvider` is SSR-safe: without `localStorage`, or when access throws (private mode, quota), it keeps state in memory.

## Grid API

### Props

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `dataProvider` | `DataProvider<T>` | required | Source of items, sort and pagination. |
| `columns` | `Column<T>[]` | required | Column definitions, see [Columns](#columns). |
| `rowOptions` | `(model: T) => RowOptions` | | Attributes for each `<tr>` (`class`, `style`, `data-*`, ...). |
| `onRowClick` | `(model: T) => void` | | Row click handler. Rows become focusable (`tabindex="0"`) and activate on Enter/Space. |
| `showLoader` | `boolean` | `true` | Show the loading indicator (the loading row, or the overlay in overlay mode) while the provider loads. |
| `loaderMode` | `'replace' \| 'overlay'` | `'replace'` | `'replace'` swaps the rows for the loading row on every load. `'overlay'` keeps rows and footer on screen under an overlay, see [Loading states](#loading-states). |
| `showFooter` | `boolean` | `true` | Show the column footer row (`<tfoot>`) built from `column.footer` / `column.footerComponent`. It renders only when at least one visible column has one of them, and not while the loader shows. |
| `emptyText` | `string` | `'No results found'` | Text of the empty state (override the whole thing with `#empty`). The empty state shows only after the first load has finished, see [Loading states](#loading-states). |
| `loadingText` | `string` | `'Loading...'` | Text of the default loader and of the default overlay label, and what a screen reader hears when a load starts, also with your own `#loader` / `#overlay`. See [Loading states](#loading-states). |
| `autoLoad` | `boolean` | `true` | Call `dataProvider.refresh()` once, when the Grid has mounted. Filters, sort and page that slot children wrote to the state provider until then are part of that load. |
| `rowKeyField` | `string` | `'id'` | Item field used as the row `:key`, and as the row-state key when `rowKey` is not set. |
| `rowKey` | `(item: T) => RowKey \| undefined` | | Row identity for expansion and other row state. Falls back to `item[rowKeyField]`. |
| `childrenField` | `string \| ((item: T) => T[] \| undefined)` | `'children'` | Where nested child rows are read from. |
| `isExpandable` | `(item: T, depth: number) => boolean` | every row | Which rows can be expanded. A row it rejects gets no chevron, see [Expandable rows](#expandable-rows). |
| `rowStateProvider` | `RowStateProvider` | new `InMemoryRowStateProvider` per Grid | Store for per-row flags such as `expanded`. |
| `filterComponents` | `Record<string, Component>` | | Your own inputs for the default filter row, keyed by `column.filter.type`, see [Custom filter components](#custom-filter-components). |
| `rowDataQa` | `'index' \| 'key'` | `'index'` | What the row's `data-qa` is built from: `row-<position>` or `row-<rowKey>` (`row-index-<position>` for a row without a key), see [Test hooks](#test-hooks). |
| `stickyHeader` | `boolean` | `false` | Keeps the header and filter rows at the top of the scroll box the grid is in (`thead { position: sticky }`, offset with `--grid-sticky-header-top`). The table wrapper then stops scrolling sideways itself, so a wide table scrolls sideways with the box. |

### Events

| Event | Payload | When |
|-------|---------|------|
| `loaded` | none | After each load the Grid starts (mount, sort, page change, filter or state change, `loadMore` of the `#pagination` slot when it brought rows). A `provider.refresh()` you call yourself does not emit it; await its promise instead. |
| `error` | `Error` | A load the Grid started rejected. To render the failure, use the `#error` slot. |
| `expand` | `(item: T, ctx: { depth: number; rowKey: RowKey })` | A row was expanded. |
| `collapse` | `(item: T, ctx: { depth: number; rowKey: RowKey })` | A row was collapsed. |

### Slots

| Slot | Scope | What it does |
|------|-------|--------------|
| `#toolbar` | `{ loading: boolean }` | Rendered first, above `#search` and the table. Grid provides its data and state provider, so `<ResetButton>`, `useGridState()` and `useGridDataProvider()` work inside it. |
| `#search` | `{ provider: DataProvider<T>, loading: boolean }` | Global search area above the table. |
| `#table` | `{ items, loading, loaded, columns, rowOptions, onRowClick, onSort, sortState }` | Replace the entire table renderer. |
| `#searchRow` | `{ columns, stateProvider }` | Replace the per-column filter row. |
| `#headerCell` | `{ column, colIndex, sortState, onSort }` | Replace the content of each header cell. |
| `#row` | `{ items }` | Replace the row-rendering loop. |
| `#expandedRow` | `{ item, depth, rowKey, toggle }` | Panel rendered below an expanded row. |
| `#empty` | none | Empty state. |
| `#loader` | none | Content of the loading row. What is announced stays `loadingText`. |
| `#error` | `{ error: Error, retry: () => Promise<void> }` | Shown above the table while the last load has failed, see [Load errors](#load-errors). Without the slot nothing is rendered for an error. |
| `#overlay` | `{ loading: boolean }` | Content of the overlay in `loaderMode="overlay"`. Always rendered; `loading` is `true` while a reload keeps the rows on screen. |
| `#pagination` | `{ pagination: PaginationInfo, setPage: (page: number) => Promise<void>, keyset: KeysetPaginationState \| null, hasMore: boolean, loadMore: () => Promise<void>, loading: boolean }` | Pager or "load more" control. Rendered when the provider has offset or keyset pagination, see [Cursor (keyset) pagination](#cursor-keyset-pagination). |

Changing sort or filters (from the grid, the state provider or the URL) goes back to page 1, sets a keyset cursor back to `null`, and reloads once.

The page lives in the state provider under the reserved key `page`:

- On mount the Grid reads it and opens that page with its first load, so `?users-page=3` or a page saved in `localStorage` survives a reload. The provider needs offset pagination by then: call `setOffsetPagination({ page: 1, pageSize })` before the Grid mounts. A value that is not a positive whole number is ignored.
- A later change of `page` in the state provider (browser back and forward with a URL state provider, or your own `stateProvider.setValue('page', '4')`) loads that page once; removing it goes to page 1.
- When filters or sort change together with `page` (one URL navigation), the page of the state wins instead of the reset to page 1.
- A page past the last one is corrected. When a load the Grid started (mount, page, state change, `retry`) answers with totals that leave the current page behind the last page, for example `?users-page=9` of a list that has shrunk to 5 pages, the Grid loads the last page instead and writes it to the state provider. That is one more request, at most once per load. `loaded` is emitted once, and the Grid stays busy in between: no empty state, and no `data-loaded` on a first load. The provider has to report totals (`totalItems` or `totalPages`); when the result has no rows at all the page stays as it is. `ArrayDataProvider` puts such a page on the last page itself, without a second load. A load you start yourself (`provider.refresh()`, or the first load with `autoLoad: false`) is not corrected.

### Loading states

The Grid tracks whether its first load has finished ("loaded once"):

- Until then the empty state (`emptyText` / `#empty`) is not rendered, so "No results found" never flashes before the data arrives.
- The root element gets `data-loaded="true"` once the first load has finished, with a result or with an error, and keeps it during later reloads. Tests can wait for `.grid[data-loaded]`.
- `aria-busy` on the root is `true` while the provider loads and before the first load has finished. A load that ends on a page past the last one counts as running until the last page has arrived (the `page` rules are under [Slots](#slots)).
- With `autoLoad: false` the Grid waits for a load that is already running when it mounts; when the provider is idle it counts as loaded and shows what the provider has.
- The first load starts in the Grid's `onMounted`, after the `setup()` and `onMounted()` of everything in its slots. A filter component in `#toolbar` can therefore write its default value or register an `ElasticSearchDataProvider` clause there: the Grid sends one request that already has it, and a page restored from the URL stays. Later state changes reload from the first page as usual.
- `#table` receives `loaded`; pass it to `GridTable` as `:loaded` when you render the default table yourself.

By default (`loaderMode="replace"`) every load swaps the rows for the loading row, which changes the table height. With `loader-mode="overlay"` a reload keeps the rows and the footer where they are and covers the table with an overlay:

```vue
<template>
  <Grid :data-provider="provider" :columns="columns" loader-mode="overlay">
    <template #overlay="{ loading }">
      <span v-if="loading">Refreshing…</span>
    </template>
  </Grid>
</template>

<script setup lang="ts">
import { Grid, ArrayDataProvider, type Column } from '@einhasad-vue/datatable-vue'

interface Row { id: number; name: string }

const provider = new ArrayDataProvider<Row>({ items: [{ id: 1, name: 'Alice' }] })
const columns: Column<Row>[] = [{ key: 'name', label: 'Name' }]
</script>
```

- The overlay element (`.grid-overlay`, `data-qa="grid-overlay"`) stays in the DOM in overlay mode and gets the class `grid-overlay--active` while it shows. Without the `#overlay` slot it shows `loadingText`.
- While there are no rows to keep (the first load, or a reload of an empty result) the loading row with `#loader` shows instead, so the table keeps a height.
- `showLoader: false` turns off both the loading row and the overlay.
- A load is announced by one status element (`.grid-status`, `role="status"`). It stays rendered next to the table in both modes, out of sight by its own inline style, and holds `loadingText` while the loading row or the overlay shows. A screen reader announces a status only when the element was on the page before its text changed, so the loading row and the overlay are not live regions themselves: `#loader` and `#overlay` decide what is on screen, `loading-text` what is announced (`loading-text=""` announces nothing).
- The default styles need the table wrapper for positioning; when you replace `#table`, render `GridTable` with `loader-mode` yourself or draw your own overlay from the slot's `loading`.

#### Silent refresh

`provider.refresh({ silent: true })` re-reads the current page in the background, for a polling timer or a push notification:

```ts
import { onBeforeUnmount } from 'vue'
import { CallbackDataProvider } from '@einhasad-vue/datatable-vue'

interface Job { id: number; status: string }

const provider = new CallbackDataProvider<Job>({
  loadFn: async () => ({ items: (await (await fetch('/api/jobs')).json()) as Job[] })
})

const timer = setInterval(() => {
  provider.refresh({ silent: true }).catch(() => {})
}, 15_000)
onBeforeUnmount(() => clearInterval(timer))
```

- The rows stay on screen and `isLoading()` stays `false`: no loading row, no overlay, no `aria-busy`, and the Grid emits no `loaded`. The rows are replaced when the response arrives.
- A failed silent refresh rejects its promise and changes nothing else: the rows stay and `getError()` keeps its value. A silent refresh that succeeds clears an earlier error, and the Grid's `#error` slot goes away with it.
- Its result is dropped when a regular load (sort, filter, page, `refresh()`) started while it was out. While a regular load is running, a silent refresh returns that load's promise instead of sending a request.
- `CallbackDataProvider`, `ElasticSearchDataProvider` and `ArrayDataProvider` support it. A custom provider receives the options as the optional argument of `refresh(options?: RefreshOptions)`; one that ignores it does a regular refresh.

### Load errors

A failed load emits `@error`. To show it in the grid, fill the `#error` slot:

```vue
<template>
  <Grid :data-provider="provider" :columns="columns">
    <template #error="{ error, retry }">
      <p>Could not load the users: {{ error.message }}</p>
      <button type="button" @click="retry">Try again</button>
    </template>
  </Grid>
</template>

<script setup lang="ts">
import { Grid, CallbackDataProvider, type Column } from '@einhasad-vue/datatable-vue'

interface User { id: number; name: string }

const provider = new CallbackDataProvider<User>({
  loadFn: async () => {
    const response = await fetch('/api/users')
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return { items: (await response.json()) as User[] }
  }
})
const columns: Column<User>[] = [{ key: 'name', label: 'Name' }]
</script>
```

- The slot renders inside `<div class="grid-error" role="alert" data-qa="grid-error">` above the table, so a screen reader announces it. Without the slot the Grid renders nothing for an error.
- When your content has a live region of its own, the container leaves `role="alert"` out, so the error is announced once and not twice. That is any element with `role="alert"`, `role="status"` or `aria-live` (`polite` or `assertive`), which the alert components of most UI kits render. The Grid looks for it each time it renders, so render that element together with the error.
- `error` is the failure of the provider's latest load. `CallbackDataProvider`, `ElasticSearchDataProvider` and the provider of `useInfiniteScroll` report it through `getError()`, also for a load you start yourself with `provider.refresh()`, and the slot goes away as soon as `getError()` is `null` again, for example after a silent refresh that succeeded. A value that is not an `Error` is wrapped in one.
- For a custom provider without `getError()` it is the failure of the last load the Grid started (mount, sort, page, filter or state change, `retry`), and it goes away when a load that sets `isLoading()` has finished or the provider's own `retry()` has resolved. The Grid cannot see a silent refresh of such a provider, so the error stays after one: implement `getError()` when you poll in the background.
- `retry()` reloads through the Grid. A provider with its own `retry()`, like the one `useInfiniteScroll` returns, is asked to repeat its failed load instead, so a list keeps its loaded pages when a next page failed. The promise never rejects, so it is safe as a click handler; a failed retry emits `@error` again and replaces `error`.
- The error stays on screen while a retry runs and goes away when a load finishes without failing. The failure of a load that a newer load has replaced is ignored.
- Rows of the last successful load stay in the table under the error. While the error shows, the empty state is not rendered.

## Columns

```ts
interface Column<T = any> {
  key?: string                                                    // item field shown by default; also the filter/sort fallback key
  label?: string | ((models: T[]) => string)                      // a function receives the current items
  labelComponent?: ComponentOptions                               // header rendered as a component
  value?: (model: T, index: number) => string | number | boolean | null | undefined
  show?: (model: T) => boolean                                    // per-cell visibility
  showColumn?: boolean | (() => boolean)                          // column visibility
  component?: (model: T, index: number, rowContext?: RowContext) => ComponentOptions
  footer?: (models: T[]) => string                                // footer aggregation (plain text)
  footerComponent?: (models: T[]) => ComponentOptions | null      // footer rendered as a component; wins over `footer`, `null` falls back to it
  footerOptions?: (models: T[]) => Record<string, unknown>        // footer cell attributes
  action?: (model: T) => void                                     // cell click handler (cell becomes focusable)
  sort?: string                                                   // sort field (omit = not sortable)
  options?: (model: T) => Record<string, unknown>                 // cell attributes (class/style/data-*)
  filter?: Filter
  expandToggle?: boolean                                          // render the expand chevron + indent in this column
}

interface Filter {
  name: string
  type?: string
  [key: string]: unknown
}
```

- `index` in `value(item, index)` and `component(item, index)` is the position of the row among the rows the table shows now, from 0. It starts at 0 again on every page, and expanded child rows count, so the row after an expanded parent with two children has its parent's index plus 3. For a row number that runs on across pages add the rows before the page: `(page - 1) * pageSize + index + 1`, with `page` and `pageSize` from `provider.getOffsetPagination()`.
- Cell values, `value()` results and footers render as **plain text**. `null`/`undefined` render empty, a `Date` renders as `toISOString()`.
- For a formatted footer (a bold total, a link) return `ComponentOptions` from `footerComponent`, for example `footerComponent: (rows) => ({ is: 'b', content: String(rows.length) })`. It receives the current items like `footer` does and is used instead of `footer` when a column has both. When it returns `null` (no total for an empty page, say), the cell shows the `footer` text, or stays empty without one.
- The default filter row (`GridSearch`) renders when the provider has a state provider and at least one column has a `filter`. It has one cell per visible column, empty where the column has no filter. Built-in filter types: `type: 'text'` (input, applied on Enter or blur) and `type: 'select'` with `options: { value: string; label: string }[]` (plus an "All" option). Both hold one value; when the state holds several values for their filter they show the first. A filter without a `type` is a text filter. Any other type renders the component registered for it in `filterComponents`; a type that is neither built in nor registered gets the text input, like an unknown `<input type>`, and a console warning in development names it. `filter.placeholder` (string) sets the input placeholder; it defaults to the column label.

### Custom filter components

Register a component per `filter.type` with the `filterComponents` prop of `Grid` (also a prop of `GridTable` and `GridSearch`). The default filter row renders it in the column's cell with two props, `filter` (the column's filter definition, including any extra keys you put on it) and `stateProvider`; type them with `FilterComponentProps`. A registered `text` or `select` replaces the built-in input; a registered `text` is also what filters without a `type` and filters of an unregistered type get. For a filter that must have no control in the row, register a component that renders nothing: `{ panelOnly: () => null }`.

```vue
<!-- DateRangeFilter.vue -->
<template>
  <span role="group" :aria-label="`Filter by ${filter.name}`">
    <input type="date" aria-label="From" :value="currentValue[0] ?? ''" @change="setRange(0, $event)">
    <input type="date" aria-label="To" :value="currentValue[1] ?? ''" @change="setRange(1, $event)">
  </span>
</template>

<script setup lang="ts">
import { useFilterField, type FilterComponentProps } from '@einhasad-vue/datatable-vue'

const props = defineProps<FilterComponentProps>()

const { currentValue, setFilter } = useFilterField({
  stateProvider: props.stateProvider,
  filterName: () => props.filter.name,
  multiple: true
})

function setRange(index: 0 | 1, event: Event): void {
  const range = [currentValue.value[0] ?? '', currentValue.value[1] ?? '']
  range[index] = (event.target as HTMLInputElement).value
  setFilter(range)
}
</script>
```

```vue
<template>
  <Grid :data-provider="provider" :columns="columns" :filter-components="filterComponents" />
</template>

<script setup lang="ts">
import { Grid, ArrayDataProvider, type Column, type FilterComponents } from '@einhasad-vue/datatable-vue'
import DateRangeFilter from './DateRangeFilter.vue'

interface Order { id: number; created: string }

const filterComponents: FilterComponents = { dateRange: DateRangeFilter }

const provider = new ArrayDataProvider<Order>({ items: [{ id: 1, created: '2026-01-15' }] })

const columns: Column<Order>[] = [
  { key: 'id', label: 'ID' },
  { key: 'created', label: 'Created', filter: { name: 'created', type: 'dateRange' } }
]
</script>
```

- The component writes to the state provider (directly or through `useFilterField()`); the Grid reloads on every state change, there is nothing to emit.
- Keep the registry a plain object, as above. Inside `ref({...})` or `reactive({...})` Vue makes the components themselves reactive and warns "Vue received a Component that was made a reactive object"; when the registry has to be reactive, use `shallowRef({...})` or wrap each component in `markRaw()`. A component test that passes the registry through `mount(Grid, { props })` of `@vue/test-utils` needs `markRaw()` too, because that makes the props deeply reactive.
- Pass the filter name as a getter (`() => props.filter.name`), so the field follows its props.
- Give the control its own accessible name; the built-in inputs use `Filter by {column label}`.
- What a multi-value filter means for the data is the data provider's job: `ArrayDataProvider` matches any of the values as a substring, a `loadFn` receives the array in `searchParams`.

### Cell components

`component` returns `ComponentOptions`: `is` is a tag name or a Vue component (for example `RouterLink`), `props` are bound with `v-bind`, `events` with `v-on`, `content` is a plain-text child, `children` are nested `ComponentOptions`.

```ts
// simplified; `props` are inferred from `is` when it is a component
interface ComponentOptions {
  is: string | Component
  content?: string
  props?: Record<string, unknown> & { key?: string | number }
  events?: Record<string, (...args: any[]) => void>
  children?: ComponentOptions[]
}
```

```ts
import type { Column } from '@einhasad-vue/datatable-vue'

interface User { id: number; name: string; active: boolean }

function editUser(id: number): void {
  console.info('edit', id)
}

export const columns: Column<User>[] = [
  {
    key: 'status',
    label: 'Status',
    component: (row) => ({
      is: 'span',
      props: { class: row.active ? 'badge-ok' : 'badge-off' },
      content: row.active ? 'Active' : 'Inactive'
    })
  },
  {
    key: 'edit',
    label: 'Actions',
    component: (row) => ({
      is: 'button',
      props: { type: 'button', 'aria-label': `Edit ${row.name}` },
      content: 'Edit',
      events: { click: () => editUser(row.id) }
    })
  }
]
```

An `events` handler fires when the rendered element emits that event (a native DOM event or a component `emit`).

## Rendering HTML (security)

Everything the grid renders from your data is **plain text**: cell values, `value()` results, footers, labels and `ComponentOptions.content`. Markup in row data shows up literally and cannot inject elements or scripts.

To render HTML on purpose, opt in per cell with `props: { innerHTML }` on a **native element**. You are responsible for sanitizing it (for example with DOMPurify); `content` and `children` are ignored when `innerHTML` is set.

```ts
import type { Column } from '@einhasad-vue/datatable-vue'

interface Post { id: number; summaryHtml: string }

declare function sanitize(html: string): string

export const columns: Column<Post>[] = [
  {
    key: 'summary',
    label: 'Summary',
    component: (post) => ({ is: 'div', props: { innerHTML: sanitize(post.summaryHtml) } })
  }
]
```

## Expandable rows

Two complementary modes; they can be combined.

**Homogeneous tree**: children share the parent's schema. Mark one column with `expandToggle: true` to render a chevron and indent. Expansion state lives in the Grid's `RowStateProvider`, keyed by `rowKey`, so it survives pagination and filters. The Grid emits `@expand` with the item; fetch its children and attach them with `provider.setRows()`, which replaces the displayed rows and keeps the other pages. For nested levels, rebuild the tree and call `setAllItems()`.

```vue
<template>
  <Grid
    :data-provider="provider"
    :columns="columns"
    :row-key="(item) => item.id"
    children-field="children"
    @expand="handleExpand"
  />
</template>

<script setup lang="ts">
import { Grid, ArrayDataProvider, type Column } from '@einhasad-vue/datatable-vue'

interface Folder { id: number; name: string; children?: Folder[] }

const provider = new ArrayDataProvider<Folder>({
  items: [{ id: 1, name: 'Documents' }, { id: 2, name: 'Photos' }]
})

const columns: Column<Folder>[] = [{ key: 'name', label: 'Name', expandToggle: true }]

async function fetchChildren(parentId: number): Promise<Folder[]> {
  const res = await fetch(`/api/folders/${parentId}/children`)
  return (await res.json()) as Folder[]
}

async function handleExpand(item: Folder): Promise<void> {
  if (item.children) return
  const children = await fetchChildren(item.id)
  provider.setRows(provider.getCurrentItems().map(row => (row.id === item.id ? { ...row, children } : row)))
}
</script>
```

**Custom expanded content (`#expandedRow` slot)**: when the expanded panel doesn't share the parent's schema (for example an order expanding into its line items), render anything. The slot receives `{ item, depth, rowKey, toggle }`.

```vue
<template>
  <Grid :data-provider="provider" :columns="columns" :row-key="(item) => item.id">
    <template #expandedRow="{ item, toggle }">
      <p>Order {{ item.id }}: {{ item.lines.join(', ') }}</p>
      <button type="button" @click="toggle">Close</button>
    </template>
  </Grid>
</template>

<script setup lang="ts">
import { Grid, ArrayDataProvider, type Column } from '@einhasad-vue/datatable-vue'

interface Order { id: number; customer: string; lines: string[] }

const provider = new ArrayDataProvider<Order>({
  items: [{ id: 1, customer: 'Acme', lines: ['Lamp', 'Desk'] }]
})

const columns: Column<Order>[] = [
  { key: 'customer', label: 'Customer', expandToggle: true }
]
</script>
```

**Rows that cannot expand (`isExpandable`)**: by default every row gets a chevron. Pass `:is-expandable="(item, depth) => boolean"` to say which rows can expand, for example leaves of a tree or orders without lines:

```vue
<template>
  <Grid
    :data-provider="provider"
    :columns="columns"
    :row-key="(item) => item.id"
    :is-expandable="(item, depth) => depth < 2 && item.childCount > 0"
  />
</template>

<script setup lang="ts">
import { Grid, ArrayDataProvider, type Column } from '@einhasad-vue/datatable-vue'

interface Folder { id: number; name: string; childCount: number; children?: Folder[] }

const provider = new ArrayDataProvider<Folder>({
  items: [{ id: 1, name: 'Documents', childCount: 3 }, { id: 2, name: 'Empty', childCount: 0 }]
})

const columns: Column<Folder>[] = [{ key: 'name', label: 'Name', expandToggle: true }]
</script>
```

- A rejected row renders a hidden spacer (`.grid-chevron-spacer`, `aria-hidden`) of the chevron's width instead of the button, so the cell text stays aligned and there is no dead control to tab to.
- A rejected row counts as collapsed even when its `expanded` flag is set: its children and its `#expandedRow` panel are not rendered, `@expand` is not emitted for it, and `RowContext.toggle()` does nothing. `RowContext.isExpandable` is `false`.
- `depth` is 0 for top-level rows.

Inside custom cell components, `useRowState()` reads and changes the same row flags (`isExpanded`, `toggleExpanded`, `get`, `set`, `toggle`, `delete`, `entries`, `clear`). The third argument of `column.component` is a `RowContext` (`depth`, `rowKey`, `isExpanded`, `isExpandable`, `toggle`, `rowState`).

## Row selection

`useRowSelection()` keeps a set of selected row keys and `selectionColumn()` turns it into a checkbox column with a "select all on this page" header:

```vue
<template>
  <p>{{ selection.selectedKeys.value.length }} selected</p>
  <button type="button" :disabled="selection.selectedKeys.value.length === 0" @click="archiveSelected">Archive</button>
  <Grid :data-provider="provider" :columns="columns" :row-state-provider="selection.rowStateProvider" />
</template>

<script setup lang="ts">
import { Grid, ArrayDataProvider, selectionColumn, useRowSelection, type Column } from '@einhasad-vue/datatable-vue'

interface User { id: number; name: string }

const provider = new ArrayDataProvider<User>({ items: [{ id: 1, name: 'Alice' }, { id: 2, name: 'Bob' }] })

const selection = useRowSelection({ dataProvider: provider })

const columns: Column<User>[] = [
  selectionColumn(selection, { rowLabel: (user) => `Select ${user.name}` }),
  { key: 'name', label: 'Name' }
]

function archiveSelected(): void {
  const ids = new Set(selection.selectedKeys.value)
  provider.setAllItems(provider.getAllItems().filter(user => !ids.has(user.id)))
  selection.clear()
}
</script>
```

`useRowSelection({ dataProvider, rowKey?, rowStateProvider?, flag? })` returns:

| Member | Meaning |
|--------|---------|
| `selectedKeys` | `ComputedRef<RowKey[]>`: keys of every selected row, on all pages. |
| `allOnPageSelected` | `ComputedRef<boolean>`: every row the provider shows now is selected (`false` for an empty page). |
| `someOnPageSelected` | `ComputedRef<boolean>`: some, but not all, rows of the page are selected (the header checkbox is indeterminate). |
| `isSelected(item)` | Whether this row is selected. |
| `toggle(item, selected?)` | Flip one row, or set it with `selected`. |
| `togglePage(selected?)` | Select every row of the current page, or clear the page when all of it is selected already; `selected` sets it explicitly. Other pages keep their selection. |
| `clear()` | Remove the whole selection. |
| `rowKeyOf(item)` | The key the selection uses for a row. |
| `rowStateProvider` | The `RowStateProvider` that holds the selection; pass it to `<Grid :row-state-provider>` so `RowContext.rowState.get('selected')` and `useRowState()` see the same flags. |

- The selection is the `selected` flag of a `RowStateProvider` (`flag` renames it), keyed by row key: it survives paging, sorting and filtering. Without `rowStateProvider` the composable creates an `InMemoryRowStateProvider`.
- `rowKey` defaults to `item.id`; when the Grid uses `:row-key` or `rowKeyField`, give the selection the same resolver. A row without a key cannot be selected.
- Keys of rows that no longer exist stay selected until you call `clear()`, so clear after a bulk action.
- `selectionColumn(selection, { key?, headerLabel?, rowLabel? })` returns a normal `Column` (`key` defaults to `'select'`). The checkboxes are `<input type="checkbox" class="grid-select-checkbox">` with `data-qa="grid-select-all"` (header) and `data-qa="grid-select-row"` (rows). Their accessible names default to "Select all rows on this page" and "Select row {key}"; pass `headerLabel` and `rowLabel` for names in your language and with the row's title.
- A click on a row checkbox does not trigger `onRowClick`.

## Accessibility

- Sort controls are `<button type="button" class="grid-sort-link">`; sortable header cells carry `aria-sort` (`ascending` / `descending` / `none`).
- `PagePagination` renders `<nav aria-label="Pagination">` with `<button type="button">` controls, `aria-current="page"` on the current page, and disabled "Previous page" / "Next page" buttons at the edges.
- Filter inputs and selects are named `Filter by {column label}`. Components you register in `filterComponents` name their own controls.
- Rows with `onRowClick` and cells with `action` are focusable and activate on Enter/Space.
- `selectionColumn()` renders native checkboxes with an accessible name each; the header checkbox is `indeterminate` while part of the page is selected.
- A load is announced by a status element that stays rendered next to the table (`.grid-status`, it says `loadingText`). The pagination summary and the scroll-pagination status are polite live regions too (`role="status"`).
- The grid root carries `aria-busy="true"` while it loads and before its first load has finished.
- The `#error` slot renders inside a `role="alert"` container. The container has no role when the slot content has a live region of its own, so one error is one announcement.
- The default styles show a visible focus outline (`--grid-focus-shadow-color`).
- Controls you render through `component` need their own accessible name (for example `aria-label` on an icon button).

## Test hooks

Stable attributes for end-to-end and component tests, so a test does not depend on CSS classes or column positions:

| Element | Attribute |
|---------|-----------|
| Grid root | `data-qa="grid"`, `data-loaded="true"` once the first load has finished, `aria-busy` |
| Row | `data-qa="row-<n>"` (position in the rendered rows, from 0), `data-row-key`, `data-depth` |
| Header, filter, body and footer cell | `data-column-key="<column.key>"`, or the `sort` field when the column has no `key`; absent when it has neither |
| Sort button | `data-qa="sort-<column.sort>"`, on the button that `GridColumnHeader` renders, so a `#headerCell` that uses `GridColumnHeader` needs no wrapper with the same `data-qa` |
| Loading row / overlay / error | `data-qa="grid-loading"`, `data-qa="grid-overlay"`, `data-qa="grid-error"`. Find the loader by these, not by its text or by `role="status"`: while a load runs `loadingText` is also in `.grid-status`, which stays on the page when the grid is idle |
| Expand chevron | `data-qa="grid-chevron"` |
| `selectionColumn()` checkboxes | `data-qa="grid-select-all"` (header), `data-qa="grid-select-row"` (rows) |
| `PagePagination` | `data-qa="grid-page-prev"`, `grid-page-next`, `grid-page-<number>` on the buttons, `grid-pagination-summary` on the summary, `grid-items-total` on the total inside it |

```ts
// Playwright
await page.locator('.grid[data-loaded]').waitFor()
await page.locator('[data-qa="sort-email"]').click()
await expect(page.locator('[data-row-key="42"] [data-column-key="status"]')).toHaveText('Active')
await page.locator('[data-qa="grid-page-next"]').click()
```

- `row-<n>` changes when the order changes. Set `row-data-qa="key"` on `Grid` (or `GridTable`) to get `data-qa="row-<rowKey>"` instead, built from `rowKey` / `rowKeyField`; a row without a key gets `data-qa="row-index-<n>"`, so its position cannot be taken for the key of another row. The default stays `'index'`.
- `rowOptions` and `column.options` can still set their own `data-qa` or `data-column-key`; theirs win.
- The edge buttons of `PagePagination` are natively `disabled`, without `aria-disabled`: assert `toBeDisabled()`.
- When you render cells yourself (`#row`, `#headerCell`), `getColumnKey(column)` returns the same value the Grid uses for `data-column-key`.

### Test helpers

`@einhasad-vue/datatable-vue/testing` holds helpers for unit tests of your own grids. They need a DOM (jsdom, happy-dom or a browser) and no particular test runner, and they are not part of the main bundle.

```ts
import { expect, it } from 'vitest'
import { flushPromises, mount } from '@vue/test-utils'
import { QueryParamsStateProvider } from '@einhasad-vue/datatable-vue'
import {
  createMockRouter,
  installIntersectionObserverMock,
  triggerIntersection,
  waitForGridLoaded
} from '@einhasad-vue/datatable-vue/testing'
import OrdersPage from './OrdersPage.vue'

it('keeps the status filter in the URL and loads more on scroll', async () => {
  const restoreIntersectionObserver = installIntersectionObserverMock()
  const router = createMockRouter({ 'search-status': 'open' })
  const stateProvider = new QueryParamsStateProvider({ router })
  const wrapper = mount(OrdersPage, { props: { stateProvider }, attachTo: document.body })
  await waitForGridLoaded(wrapper.element)

  stateProvider.setFilter('status', 'closed')
  await waitForGridLoaded(wrapper.element)
  expect(router.currentRoute.value.query['search-status']).toBe('closed')

  const rowsBefore = wrapper.findAll('tbody tr').length
  triggerIntersection(wrapper.element)
  await flushPromises()
  expect(wrapper.findAll('tbody tr').length).toBeGreaterThan(rowsBefore)

  wrapper.unmount()
  restoreIntersectionObserver()
})
```

| Helper | What it does |
|--------|--------------|
| `createMockRouter(initialQuery?, initialHash?)` | A `RouterLike` for `QueryParamsStateProvider` and `HashStateProvider`. `replace()` applies the location to `currentRoute` at once and adds it to `router.replaced`. Assign `router.currentRoute.value` to act as a navigation from outside, such as the browser's back button. Wrap `router.replace` with your runner's spy when you need call assertions. |
| `installIntersectionObserverMock()` | Replaces the global `IntersectionObserver` with one that only `triggerIntersection()` drives. Call it before you mount; the function it returns puts the previous one back. |
| `triggerIntersection(target, isIntersecting = true)` | Tells the observers of `target`, and of every observed element inside it, that it entered or left the viewport. `triggerIntersection(wrapper.element)` brings the sentinel of a `ScrollPagination` into view. Returns how many observed elements were notified. |
| `intersectionObserversOf(target)` | The observers that watch `target` or an element inside it. Read `root` and `rootMargin` of one to check what a `ScrollPagination` is observed against: `expect(intersectionObserversOf(wrapper.element)[0].root).toBe(box)`. |
| `resetIntersectionObservers()` | Forgets the observers created so far, for example in `afterEach`. |
| `waitForGridLoaded(root = document, { timeout = 1000 })` | Resolves when every Grid in `root` has finished a load and is not loading: `data-loaded="true"` without `aria-busy="true"`. It waits one Vue tick first, so a load that a filter or sort change has just started counts. A load that failed counts as finished. Rejects with an error when that has not happened after `timeout` milliseconds, or when `root` holds no Grid by then. |

`waitForGridLoaded()` watches the DOM with a `MutationObserver` and uses a timer for the timeout: with fake timers the timeout does not fire until you advance them. The Grid is not busy while `useInfiniteScroll` appends a page, so after `triggerIntersection()` wait for the rows (`flushPromises()`), not for the Grid. In a browser test wait for the same marker: `page.locator('.grid[data-loaded="true"][aria-busy="false"]')`.

## API surface

Everything below is exported from `@einhasad-vue/datatable-vue`. The [test helpers](#test-helpers) (`createMockRouter`, `installIntersectionObserverMock`, `triggerIntersection`, `intersectionObserversOf`, `resetIntersectionObservers`, `waitForGridLoaded` and the types `MockRouter`, `WaitForGridLoadedOptions`) come from `@einhasad-vue/datatable-vue/testing`.

| Group | Exports |
|-------|---------|
| Components | `Grid`, `GridTable`, `GridColumnHeader`, `GridSearch`, `DynamicComponent`, `PagePagination`, `ScrollPagination`, `ResetButton` |
| Data providers | `ArrayDataProvider`, `CallbackDataProvider`, `ElasticSearchDataProvider`, `DefaultElasticResponseAdapter` |
| State providers | `InMemoryStateProvider`, `QueryParamsStateProvider`, `LocalStorageStateProvider`, `HashStateProvider` |
| Row state | `InMemoryRowStateProvider`, `rowStateInjectionKey` |
| Composables | `useFilterField`, `useRowState`, `useRowSelection`, `useInfiniteScroll`, `useScrollAnchor` |
| Column factories | `selectionColumn` |
| Injection helpers | `provideGridDataProvider`, `useGridDataProvider`, `provideGridState`, `useGridState` |
| Utilities | `toQueryParams`, `getCellValue`, `getColumnLabel`, `shouldShowColumn`, `shouldShowCell`, `getCellComponent`, `getCellOptions`, `getRowOptions`, `getFooterContent`, `getFooterComponent`, `getFooterOptions`, `getColumnKey`, `buildAttributes`, `mergeClasses`, `normalizeStyle` |
| Types | `DataProvider`, `DataProviderConfig`, `LoadOptions`, `LoadResult`, `RefreshOptions`, `SortState`, `SortOrder`, `RouterLike`, `RouteLocation`, `Column`, `ComponentOptions`, `Filter`, `FilterComponentProps`, `FilterComponents`, `RowOptions`, `PaginationInfo`, `KeysetPaginationState`, `KeysetPosition`, `OffsetPaginationState`, `RowKey`, `RowStateProvider`, `RowStateScoped`, `RowContext`, `StateProvider`, `ReactiveState`, `ArrayDataProviderConfig`, `CallbackDataProviderConfig`, `CallbackLoadFn`, `CallbackSortFn`, `CallbackKeysetPaginationFn`, `CallbackOffsetPaginationFn`, `CallbackResponseAdapter`, `CallbackDedupe`, `ToQueryParamsOptions`, `QuerySortFormat`, `QuerySort`, `ElasticsearchDataProviderConfig`, `ElasticResponseAdapter`, `ElasticResponseAdapterFn`, `ElasticQuery`, `ElasticResponse`, `ElasticHttpClient`, `ElasticClauseFn`, `ElasticCompositePagination`, `FilterValue`, `QueryParamsStateProviderConfig`, `LocalStorageStateProviderConfig`, `HashStateProviderConfig`, `UseFilterFieldOptions`, `UseFilterFieldReturn`, `UseMultipleFilterFieldOptions`, `UseMultipleFilterFieldReturn`, `UseRowStateOptions`, `UseRowStateReturn`, `UseRowSelectionOptions`, `UseRowSelectionReturn`, `UseInfiniteScrollOptions`, `UseInfiniteScrollReturn`, `ScrollAnchor`, `UseScrollAnchorOptions`, `UseScrollAnchorReturn`, `SelectionColumnOptions`, `ScrollPaginationInfo` |

Building blocks for custom layouts:

- `GridTable` is the default table (`columns`, `items`, `stateProvider`, `loading`, `loaded`, `loaderMode`, `isExpandable`, `sortState`, `onSort`, ...; emits `filterChange`, `expand`, `collapse`). `loaded` defaults to `true`; while it is `false` the empty state is not rendered. Use it inside the `#table` slot to keep the default rendering.
- `GridColumnHeader` renders one header (`column`, `items?`, `sortState?`, `nextSortOrder?`; emits `sort` with a `SortState`).
- `GridSearch` is the default filter row (`columns`, `stateProvider`, `filterComponents?`; emits `filterChange`). Its cells are keyed by filter name, so hiding or showing a column never hands a cell to another filter.
- `DynamicComponent` renders a `ComponentOptions` object (`options` prop).
- `ResetButton` is renderless. Its default slot gets `{ reset, hasActiveFilters }`; `reset()` clears the state provider and refreshes. It must be rendered inside `<Grid>` (for example in `#toolbar`) or below your own `provideGridDataProvider()` / `provideGridState()`.
- `useFilterField({ stateProvider, filterName, defaultValue?, lazy?, multiple? })` returns `{ currentValue, localValue, setFilter, clearFilter, commit }` for custom filter inputs. By default (`lazy: true`) `localValue` edits reach the state provider on `commit()`; with `lazy: false` every edit is committed. Values are strings (the first value when the state holds several); with `multiple: true` they are `string[]` (`[]` when the filter is empty), `defaultValue` is a `string[]` and an empty selection clears the filter. What a control writes is stored as text: a number or a boolean becomes its string, so a native `<select v-model="localValue">` with `:value="1"` options works; `null`, `undefined` and objects are an empty value. `filterName` is a string, a ref or a getter (`() => props.filter.name`): when it changes, the field reads and writes the filter it names now. `defaultValue` is applied once, at setup.
- `provideGridDataProvider` / `provideGridState` and `useGridDataProvider` / `useGridState` share a data provider and state provider with descendants. `Grid` calls the `provide*` helpers itself. `useGridState()` and `useGridDataProvider<T>()` return `undefined` outside a Grid; pass `{ required: true }` to get a non-optional result and an error instead of `undefined`: `const state = useGridState({ required: true })`.
- `rowStateInjectionKey` is the injection key of the Grid's `RowStateProvider` (used by `useRowState()`).
- The utilities are the pure helpers the default renderer uses (cell value and label resolution, visibility checks, attribute and class merging), exported for custom renderers.

## Styles

| Import | Contents |
|--------|----------|
| `@einhasad-vue/datatable-vue/grid-default-styles.css` | Default look of the grid, filter row and pagination. Defines the `--grid-*` custom properties. |
| `@einhasad-vue/datatable-vue/themes/classic.css` | Classic theme: overrides the `--grid-*` properties using `light-dark()` for automatic light and dark mode. Import after the default styles. |
| `@einhasad-vue/datatable-vue/themes/material.css` | Material theme, same mechanism. Import after the default styles. |
| `@einhasad-vue/datatable-vue/style.css` | Component-scoped styles (the `ScrollPagination` sentinel). Import it when you use `ScrollPagination`. |

The `@einhasad-vue/datatable-vue/themes` JS entry is **deprecated**: it re-exports the main bundle and will be removed in 1.0. Import from the package root instead.

### Custom properties

Theme the grid by overriding custom properties. The default styles declare them on `.grid`, so override them on `.grid` (or a more specific selector) in a stylesheet loaded after the default styles. Values set on `:root` are shadowed by the `.grid` declarations.

```css
.grid {
  --grid-border-color: #e0e0e0;
  --grid-header-bg: #f8f9fa;
  --grid-row-hover-bg: #f5f5f5;
}
```

Declared by `grid-default-styles.css` (`themes/classic.css` and `themes/material.css` override every one of these with light and dark values):

| Property | Default | Styles |
|----------|---------|--------|
| `--grid-border-color` | `#ddd` | Table outline and the borders of header, filter, body and footer cells and of the filter select |
| `--grid-header-bg` | `#f5f5f5` | Background of the header row, filter row and footer row |
| `--grid-header-color` | `#333` | Header cell text |
| `--grid-row-hover-bg` | `#f9f9f9` | Row background on hover |
| `--grid-button-bg` | `#fff` | Pagination button background |
| `--grid-button-border` | `#d9d9d9` | Pagination button border |
| `--grid-button-color` | `#333` | Pagination button text |
| `--grid-button-hover-bg` | `#f5f5f5` | Pagination button background on hover |
| `--grid-button-active-bg` | `#1890ff` | Current page button background and border; filter select border on focus |
| `--grid-button-active-color` | `#fff` | Current page button text |
| `--grid-button-disabled-bg` | `#f5f5f5` | Disabled pagination button background |
| `--grid-button-disabled-color` | `#999` | Disabled pagination button text |
| `--grid-empty-color` | `#767676` | Empty-state text |
| `--grid-loader-color` | `var(--grid-empty-color)` | Default loader text ("Loading...") |
| `--grid-body-bg` | `#fff` | Empty-state row background; fallback for `--grid-expanded-bg` |
| `--grid-input-bg` | `#fff` | Filter select background |
| `--grid-pagination-summary-color` | `#666` | Pagination summary text ("Showing 1-10 of 47 items") |
| `--grid-focus-shadow-color` | `#1677ff` | Keyboard focus outline of the sort control, filter inputs, pagination buttons and focusable rows/cells; filter select focus ring |
| `--grid-cell-color` | `#333` | Table and body cell text; fallback for `--grid-input-color` |
| `--grid-cell-bg` | `transparent` | Body cell background |
| `--grid-table-bg` | `#fff` | Table background |
| `--grid-input-color` | `#333` | Filter input and select text |
| `--grid-cell-padding` | `8px 12px` | Padding of header, filter, body and footer cells |
| `--grid-font-size` | `14px` | Table, empty state, pagination buttons and summary |
| `--grid-border-radius` | `4px` | Filter select, filter input focus outline, pagination buttons |

Optional, not declared (the default styles fall back to the value shown; themes don't set them):

| Property | Fallback | Styles |
|----------|----------|--------|
| `--grid-text-color` | `#111` | Fallback for `--grid-sort-active-color` |
| `--grid-text-muted` | `#999` | Filter input search icon; fallback for `--grid-sort-color` |
| `--grid-sort-color` | `var(--grid-text-muted, #999)` | Sort icon of an unsorted column |
| `--grid-sort-active-color` | `var(--grid-text-color, #111)` | Active sort icon, and the icon and text of a filter input that has a value |
| `--grid-focus-ring` | `0 0 0 2px var(--grid-focus-shadow-color)` | Filter select `box-shadow` on focus |
| `--grid-overlay-bg` | `color-mix(in srgb, var(--grid-table-bg) 65%, transparent)` | Backdrop of the loading overlay (`loaderMode="overlay"`). Browsers without `color-mix()` get `rgba(255, 255, 255, 0.65)` |
| `--grid-expanded-bg` | `var(--grid-body-bg)` | Background of the `#expandedRow` panel row |
| `--grid-expanded-padding` | `12px var(--grid-cell-padding, 8px 12px)` | Padding of the `#expandedRow` panel cell |
| `--grid-chevron-color` | `currentColor` | Expand chevron |
| `--grid-chevron-hover-bg` | `rgba(0, 0, 0, 0.06)` | Expand chevron background on hover |
| `--grid-chevron-focus-color` | `#3b82f6` | Expand chevron focus outline |
| `--grid-depth-indent` | `1.25rem` | Indent per tree level before the chevron (set inline by the chevron) |
| `--grid-sticky-header-top` | `0` | Where the header sticks with `stickyHeader`, for a box with its own toolbar on top |

Changed defaults, for accessibility: `--grid-focus-shadow-color` is now a solid `#1677ff` used for visible focus outlines (was the faint `rgba(24, 144, 255, 0.1)` glow), and `--grid-empty-color` is `#767676` for 4.5:1 text contrast (was `#999`). Override them on `.grid` to restore the old look.

Or write your own CSS against the `grid-*` class names; the default styles are a starting point, not a requirement. Selectors are element-agnostic (`.grid-sort-link`, `.grid-pagination-link`).

## TypeScript

Everything is typed. `Grid` is generic over the row type, inferred from `dataProvider`, and `Column<T>`, `DataProvider<T>` and the slot scopes follow it:

```ts
import { ArrayDataProvider, type Column, type DataProvider } from '@einhasad-vue/datatable-vue'

interface User { id: number; name: string; email: string }

const users: User[] = [{ id: 1, name: 'Alice', email: 'alice@example.com' }]

export const provider: DataProvider<User> = new ArrayDataProvider<User>({ items: users })
export const columns: Column<User>[] = [
  { key: 'id', sort: 'id', value: (u) => u.id }
]
```

## Browser support

Modern evergreen browsers (Chrome, Firefox, Safari, Edge), ES2020+. The theme files use CSS `light-dark()`.

## Contributing

Issues and PRs welcome. CI runs these gates on every push and PR; run them locally before opening a PR:

```bash
npm run typecheck        # vue-tsc on the library
npm run typecheck:demo   # vue-tsc on the docs site
npm run lint             # ESLint
npm run test:coverage    # unit tests with coverage thresholds
npm run build            # library build
npm run typecheck:dist   # type-check the published declarations as a consumer
npm pack --dry-run       # package contents
npm run demo:build       # docs site build
```

Development:

```bash
npm install
npm run dev          # lib dev server
npm run demo         # docs site dev server
npm test             # unit tests (watch)
```

## License

[MIT](LICENSE)
