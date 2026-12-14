# Changelog

All notable changes to `@einhasad-vue/datatable-vue` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).
Before 1.0, a behaviour change bumps the minor version and a fix bumps the patch version.

## [Unreleased]

## [0.7.0] - 2026-12-14

## [0.7.0] - 2026-12-14

### Added
- `ScrollPagination` props `root` (`HTMLElement | 'auto' | null`, default `null`) and `rootMargin` (default `'100px'`). Inside a scroll box the 100px prefetch had no effect, because the margin extended the viewport, not the box: the next page started loading only when the sentinel was already visible. Pass `root="auto"` (the nearest ancestor with `overflow-y: auto | scroll | overlay`) or the box element. The default is unchanged.
- `useInfiniteScroll` option `silentRefresh: 'first-page' | 'loaded-pages'`. With `'loaded-pages'`, `dataProvider.refresh({ silent: true })` fetches every loaded page again (in parallel in offset mode, one after another in keyset mode) and replaces the list at once; a failure keeps the rows, sets `error` and waits for `retry()`, and the refresh is dropped when a newer load starts. The default `'first-page'` behaves as before.
- `useInfiniteScroll` option `rowKey` and the returned `dropped`: rows already in the list are left out when a page arrives (offset paging repeats rows when rows are inserted on the server), and a page of only such rows is followed by the next one. `UseInfiniteScrollOptions` takes the row type as an optional type argument for it.
- `useScrollAnchor(box, { rows, resetOn, rowSelector })` keeps the first visible row in place when rows leave or come back at the top or are refreshed (needed in Safari, which has no `overflow-anchor`), and scrolls the box to the top when the list starts over. Types `ScrollAnchor`, `UseScrollAnchorOptions`, `UseScrollAnchorReturn` are exported.
- `stickyHeader` prop on `Grid` and `GridTable` (class `grid-table-wrapper--sticky-header`, optional custom property `--grid-sticky-header-top`).
- Test helper `intersectionObserversOf(target)` in `@einhasad-vue/datatable-vue/testing`; the mock observer keeps the `root` it was created with.

## [0.6.0] - 2026-11-29

### Security
- `buildAttributes` stores a `__proto__` key as an own attribute instead of replacing the result object's prototype.

### Changed
- The default filter row shows the text input for a filter without a `type` and for a `type` that is neither built in (`text`, `select`) nor registered in `filterComponents`; for such a type a console warning in development names it. Before, the cell was empty and the column could not be filtered. A component registered as `text` is used for them too. What to do: give the filter its type and register a component for it. For a filter that must stay without a control in the row, register a component that renders nothing (`filterComponents: { panelOnly: () => null }`) or take `filter` off the column.
- The Grid's first load (`autoLoad`) runs once, when the Grid has mounted, and includes every filter, sort and page written to the state provider until then, for example by a filter component in `#toolbar` that sets its default in `setup()` or registers an `ElasticSearchDataProvider` clause in `onMounted()`. Before, such a write reloaded the Grid ahead of its first load: two requests on mount, the first without the clause, and a page restored from the URL went back to 1. State changes after the first load reload from the first page as before, and with `autoLoad: false` nothing changes. What to do: remove code that skipped or ignored the first of the two requests; a test that counted two loads on mount now sees one.
- The Grid opens the page stored in the state provider with its first load, so `?users-page=3` or a page saved in `localStorage` survives a reload; before, it always opened page 1 while the state still said `page=3`. What to do: remove code that read the stored page and called `setPage()` or `setOffsetPagination()` after mount (it now costs a second request), and give the provider its offset pagination before the Grid mounts (`setOffsetPagination({ page: 1, pageSize })`), because a provider without it has no page to restore. A grid that must always open on page 1 calls `stateProvider.deleteValue('page')` before it mounts.
- A change of `page` in the state provider (browser back and forward with a URL state provider, or `stateProvider.setValue('page', ...)`) loads that page; before, it was ignored. A page change the Grid makes itself still loads once. What to do: remove a watcher on the route or on the state that called `setPage()` for back and forward navigation, it would load the page a second time.
- A sort or filter change sets the keyset cursor back to `null` before the reload, not only the offset page; before, a "load more" list kept its cursor and appended the next page of the newly sorted or filtered result. What to do: remove code that reset the cursor with `setKeysetPagination({ cursor: null, ... })` on a sort or filter change. A list that accumulates pages itself has to start over when the Grid reloads with a `null` cursor; `useInfiniteScroll` does that.
- A page past the last page is corrected. When a load the Grid started answers with totals that leave the current page behind the last one (a stored `?page=9` of a list that now has 5 pages, or a list that got shorter before a page click), the Grid loads the last page with one more request and writes it to the state provider; `loaded` is emitted once and the Grid stays busy in between. Before, the table was empty ("No results found") next to a pager without a current page. What to do: remove your own "page is out of range" redirect; a test that counted the requests of such a load now sees two.
- `ElasticSearchDataProvider` writes `defaultSort` into the state provider only when that holds no sort; before, it replaced the sort restored from the URL or `localStorage` when the provider was created. A grid opened from a link or a stored state with a sort now shows that sort, not the default. What to do: remove code that read the sort before creating the provider and set it again afterwards. A grid that must always open with one sort sets it itself with `stateProvider.setSort(field, order)` before the first load.
- `ElasticSearchDataProvider.refresh()` keeps the current rows until the response arrives; before, it emptied them first, so `getCurrentItems()` was `[]` during the request and after a failed refresh. With the default `loaderMode="replace"` the Grid looks the same (the loading row replaces the rows). What to do: code that read an empty `getCurrentItems()` as "refresh is running" must use `isLoading()`; to clear the rows on purpose call `setRows([])`.
- **Types: `DataProvider.getStateProvider(key?: string)` returns `StateProvider`, no longer `StateProvider | null`,** and its key is optional. The built-in providers always had a state provider, so `provider.getStateProvider()` needs no null check anymore. What to do: a custom provider that returned `null` now fails to compile; return an `InMemoryStateProvider` kept in a field instead. At runtime the Grid still accepts `null` and renders without a state provider.
- The `#pagination` slot is also rendered for a provider that has only keyset pagination; before, it rendered only with offset pagination. For such a provider `pagination` is `{ currentPage: 1, totalPages: 0, totalItems: 0, pageSize }`, so a `PagePagination` in the slot still renders nothing, but any other markup you put in the slot now shows. Guard it with `v-if="!keyset"` if it is for numbered pages only.
- The empty state (`emptyText` / `#empty`) is rendered only after the first load has finished; before, "No results found" showed until the first response arrived (always with `showLoader: false`, for one frame otherwise). With `autoLoad: false` and an idle provider nothing changes. Remove your own "initial load done" guard around `#empty`.
- `aria-busy` on the grid root is also `true` before the first load has finished, not only while the provider loads.
- The sort button of `GridColumnHeader` carries `data-qa="sort-<field>"` itself. What to do: when your `#headerCell` wraps `GridColumnHeader` in an element with that same `data-qa`, remove yours; two elements with one `data-qa` fail a strict locator (Playwright).
- A load is announced by one status element (`.grid-status`, `role="status"`) that stays rendered next to the table, out of sight, and holds the loading text while the loading row or the overlay shows; before, `.grid-loader` carried `role="status"` and entered the page together with its text, which screen readers often do not announce. `.grid-loader` has no role anymore. What to do: when your `#loader` shows a translated text, also set the new `loading-text` prop; in tests find the loader by `data-qa="grid-loading"`, because `getByRole('status')` now finds the status element on an idle grid too, and with the default loader the text "Loading..." is on the page twice while a load runs.
- **Breaking: filter values are `string | string[]`** (exported as `FilterValue`). `StateProvider.getFilter()`, `getValue()`, `getAllFilters()`, `getAllValues()` and `state.filters` return `string | string[]`, the setters accept it, and `LoadOptions.searchParams` (the first argument of `CallbackDataProvider`'s `loadFn`) is `Record<string, string | string[]>`. What to do:
  - Code that reads a filter as a string must narrow it: `const first = Array.isArray(value) ? value[0] : value`. A `loadFn` that spreads `searchParams` into `URLSearchParams` must append array entries one by one (see the README example).
  - A custom `StateProvider` must store an array as given and return it whole. It still compiles with string-typed methods, but multi-value inputs lose values until it is updated.
  - `QueryParamsStateProvider` returns every value of a repeated query param (`?search-status=a&search-status=b` gives `['a', 'b']`), also when it re-reads the URL after a route change; before it kept only the first. If you repaired this by reading `router.currentRoute.value.query` yourself, remove that code.
  - A filter with one value is always a string and an empty array clears the filter, in every built-in provider. URLs and stored state written by earlier versions load unchanged.

### Fixed
- `column.component` is called once per cell and render; before, the table called it twice (and built the row context twice).
- Types: `ElasticSearchDataProvider.getStateProvider()` accepts the optional `key` of the `DataProvider` interface, like `ArrayDataProvider` and `CallbackDataProvider`, and ignores it; before, `provider.getStateProvider('default')` on a variable typed with the class did not compile (TS2554).
- `ElasticSearchDataProvider` ignores the response of a superseded request: only the latest `load()` updates rows, total, aggregations and the loading flag, like `CallbackDataProvider`. Before, an older response that arrived last replaced the newer rows. Remove your own "latest request wins" guard around `httpClient`.
- `ElasticSearchDataProvider` keeps its total in reactive state, so `getOffsetPagination()` and `getTotalHits()` update when a response arrives and a pager in `#pagination` shows after the first load. Before, the pager stayed hidden until the pagination state was set again. Remove a `setOffsetPagination()` call you made after `load()` only for that.
- `ElasticSearchDataProvider` with `pageSize: 0` (a request for aggregations only) reports `totalPages: 0` in `getOffsetPagination()`. Before, it was `Infinity`, or `NaN` when there were no hits, so a pager bound to it never ended.
- `useFilterField` accepts `filterName` as a string, ref or getter and follows it. Before, the name was read once at setup, so a filter cell reused for another column kept writing the old filter.
- `GridSearch` keys its cells by filter name instead of column position, so hiding or showing a column no longer reuses a filter cell for another filter.
- `CallbackDataProvider` rejects a load whose result has no `items` array with an error that names the fix (return `{ items }` or pass `responseAdapter`) and keeps its rows. Before, the load failed with a `TypeError`, and for a result object without `items` the rows had already become `undefined`, which broke the Grid's render.
- `useFilterField` stores a value that is not a string as text. A number or a boolean written by a control (a native `<select v-model="localValue">` with `:value="1"` options) becomes its string, `null`, `undefined` and objects clear the filter, and a numeric `defaultValue` is applied. Before, `localValue` with `lazy: false` and `commit()` threw `value.trim is not a function`, `setFilter(1)` put the number into the state and a numeric `defaultValue` was ignored. The types are unchanged: values are read back as strings.

### Added
- `CallbackDataProvider` speaks REST without a wrapper class:
  - `responseAdapter(response)` maps what `loadFn` resolves to (a server envelope) to `{ items, pagination }`. The envelope is the new second type argument: `new CallbackDataProvider<User, UserList>(...)`. The types require the adapter when `loadFn` does not resolve to a `LoadResult`. Without the adapter nothing changes, and the row type is still inferred from `loadFn`.
  - `params` in the config, `setParams(params)` and `getParams()` hold base params that are not filters. `loadFn` receives them as `options.params` (new optional field of `LoadOptions`).
  - `dedupe: 'tick' | 'in-flight'` shares one `loadFn` call between identical loads of the same tick, or for as long as the first is pending. Off by default. A reload in a later tick, while the same load is still pending, sends a new request with `'tick'` and none with `'in-flight'`.
  - When the provider replaces a wrapper class of your own: the promise of a `load()` that a newer load has superseded resolves with the result of its own request, not with the newest one. Read `getCurrentItems()` for the rows on screen.
  - Types `CallbackResponseAdapter` and `CallbackDedupe` are exported.
- New entry `@einhasad-vue/datatable-vue/testing` with helpers for unit tests of your grids: `createMockRouter()` (a `RouterLike` whose `replace()` applies at once and is recorded in `router.replaced`), `installIntersectionObserverMock()` / `triggerIntersection()` / `resetIntersectionObservers()` (drive a `ScrollPagination` sentinel), and `waitForGridLoaded(root?, { timeout? })`. It depends on `vue` only, needs no test runner and is not part of the main bundle.
- `ElasticSearchDataProvider` pages `composite` aggregations with a cursor:
  - `compositeCursors: string[]` in the config lists the aggregations. The cursor of each is kept in the state provider as JSON under `after-<aggregation>` (in the URL with `QueryParamsStateProvider`) and sent as `composite.after`. It is a state value like a filter: `getAllFilters()` and `toQueryParams()` include it (leave it out with `exclude: ['after-<aggregation>']`), and `ResetButton` counts it as an active filter and drops it on reset.
  - `getCompositePagination(name?)` returns `{ after, next, hasNextPage, hasPreviousPage }` and is reactive. `nextCompositePage(name?)` and `firstCompositePage(name?)` change the page and never reject.
  - A load drops the cursor when a filter or the sort in the state provider changed since the load before it.
  - With `compositeCursors` set, requests with the same body that start in the same tick are sent once, so a page change inside a Grid costs one request.
  - Type `ElasticCompositePagination` is exported. Replace code that wrote `after` into the aggregation config with `setAggregations()`.
- `ElasticSearchDataProvider` takes `responseAdapter` as a function too, `(raw) => ElasticResponse`, like `CallbackDataProvider`. The object with `adapt()` keeps working. Type `ElasticResponseAdapterFn` is exported.
- `ElasticSearchDataProvider` option `rows: (response) => T[]` builds the rows from a response, for example from aggregation buckets. Default: the `_source` of every hit, as before.
- `ElasticSearchDataProvider.aggregation(response, name)` (static) and `getAggregation(name)` (last response) return one aggregation without the `filter` wrapper a post filter adds. Only the wrapper the provider added to that request is removed, so an aggregation named `value` or `buckets` and a `filter` aggregation of your own come back whole. `getAggregations()` and `getAggregation()` are reactive now, so a computed or a watcher over them updates when a response arrives.
- `ElasticSearchDataProvider` turns state-provider filters into query clauses:
  - `clauses: Record<string, (value) => clause>` in the config, `registerClause(name, builder)` and `unregisterClause(name)`. A filter with a value and a builder under its name adds the returned clause to every request.
  - `alwaysFilters: unknown[]` are clauses for every request.
  - `filtersIn: 'post_filter' | 'query'` (default `'post_filter'`) decides where they go: `post_filter.bool.must` (aggregations get the same clauses in a `filter` wrapper) or `query.bool.filter`.
  - `beforeLoad(provider)` runs before every load builds its request, for example to rebuild aggregations.
  - `ElasticSearchDataProvider.termClause(field)` builds `term` / `terms` clauses. `getRequestBody()` includes the clauses; it does not run `beforeLoad`. Type `ElasticClauseFn` is exported, and `ElasticsearchDataProviderConfig` takes the row type as an optional type argument.
  - Without these options the request is built as before. Remove code that replaced `provider.load` to add clauses.
- `useInfiniteScroll(provider, { mode: 'offset' | 'keyset', pageSize, bufferSize? })` accumulates the pages of a provider that serves one page per load. It returns the `dataProvider` to give to the Grid, `items`, `hasMore` / `hasEarlier`, `loadMore()` / `loadEarlier()`, `reload()`, `loading` / `loadingMore`, `error` / `retry()`, `skipped` and a `pagination` object for `ScrollPagination`. The Grid starts the list over on a sort or filter change, rows stay on screen while more load, `bufferSize` caps the rows in the DOM, and a failed page is not requested again until `retry()`. `refresh({ silent: true })` replaces the list with a fresh first page, unless a next page was asked for while it was out. Types `UseInfiniteScrollOptions` and `UseInfiniteScrollReturn` are exported. Replace your own page accumulation and sliding window with it.
- Optional `loadMore?(): Promise<void>` on the `DataProvider` interface. When a provider has it, `loadMore` of the `#pagination` slot calls it to append the next page, and the Grid emits `loaded` when the rows changed (not for a call that did nothing) or `error` when it rejects. Existing providers need no change.
- `provider.refresh({ silent: true })` reloads in the background on `CallbackDataProvider`, `ElasticSearchDataProvider` and `ArrayDataProvider`: the rows stay, `isLoading()` stays `false`, a failure only rejects the promise, and the result is dropped when a regular load started meanwhile. `DataProvider.refresh()` takes the optional `RefreshOptions` (exported); custom providers need no change.
- `loadFn` of `CallbackDataProvider` can return `keyset: { cursor, hasNextPage }` (type `KeysetPosition`, new optional field of `LoadResult`). The provider stores it as its keyset state for the latest load only, so a late response of a superseded request cannot overwrite the cursor. Calling `provider.setKeysetPagination()` inside `loadFn` keeps working.
- `CallbackDataProvider.getKeysetPagination()` is reactive, so the `#pagination` slot follows a cursor you store outside a Grid load.
- `toQueryParams(stateProvider, { exclude?, sortFormat? })` returns the filters and the sort of a state provider as flat request params (`{ status: ['open', 'held'], sort: '-name' }`), for a `loadFn`, an export download or a link. `sortFormat` is `'signed'` (default), `'field-order'` or a function. Types `ToQueryParamsOptions`, `QuerySortFormat` and `QuerySort` are exported.
- The `#pagination` slot gets `keyset` (the provider's keyset state or `null`), `hasMore`, `loadMore()` and `loading`, everything a "load more" button or `ScrollPagination` needs. `loadMore()` loads the next page through the Grid and never rejects.
- Bulk row selection: `useRowSelection({ dataProvider })` returns `selectedKeys`, `allOnPageSelected`, `someOnPageSelected`, `isSelected`, `toggle`, `togglePage`, `clear` and the `rowStateProvider` that holds the selection (the `selected` flag of the existing row state). `selectionColumn(selection)` returns a checkbox column with a "select all on this page" header checkbox (indeterminate for a partly selected page) and accessible names. Types `UseRowSelectionOptions`, `UseRowSelectionReturn`, `SelectionColumnOptions` are exported.
- Test hooks, all additive: `PagePagination` buttons and summary carry `data-qa` (`grid-page-prev`, `grid-page-next`, `grid-page-<number>`, `grid-pagination-summary`); header, filter, body and footer cells carry `data-column-key` (the column `key`, else its `sort` field); the sort button carries `data-qa="sort-<field>"`. `getColumnKey(column)` is exported.
- `rowDataQa: 'index' | 'key'` prop on `Grid` and `GridTable`. `'key'` builds the row's `data-qa` from the row key (`row-42`) instead of its position; a row without a key gets `row-index-<position>`. The default `'index'` keeps `row-0`, `row-1`, ...
- `useGridState({ required: true })` and `useGridDataProvider<T>({ required: true })` return a non-optional provider and throw a descriptive error when there is none. Without the option both return `undefined` outside a Grid, as before.
- `isExpandable: (item, depth) => boolean` prop on `Grid` and `GridTable` decides which rows can be expanded. A rejected row gets a hidden spacer instead of the chevron, counts as collapsed, and reports `RowContext.isExpandable === false`. Without the prop every row is expandable, as before.
- `#error="{ error, retry }"` slot on `Grid`: shown above the table in a `role="alert"` container while the provider's latest load has failed (for a provider without `getError()`: the last load the Grid started). The container leaves the role out when the slot content has a live region of its own (`role="alert"`, `role="status"` or `aria-live`, as the alert components of UI kits have), so the error is announced once. `retry()` reloads (or asks a provider that has its own `retry()`) and never rejects. Without the slot nothing changes, `@error` is emitted as before.
- Optional `retry?(): Promise<void>` on the `DataProvider` interface. When a provider has it, `retry` of the `#error` slot calls it instead of reloading. The provider of `useInfiniteScroll` has it: after a failed next page, "Try again" in the Grid's `#error` slot asks for that page again and keeps the loaded rows; after a failed first page it starts over. Existing providers need no change.
- Optional `getError?(): Error | null` on the `DataProvider` interface. A provider that implements it is the only source of the `#error` slot: the slot shows what it returns, also for loads the Grid did not start, and goes away when it returns `null`, for example after a silent refresh that succeeded. Existing custom providers need no change.
- `CallbackDataProvider` and `ElasticSearchDataProvider` implement `getError()`: the failure of their latest load (reactive, wrapped in an `Error` when it is not one), `null` again once a load succeeds. The failure of a superseded load is ignored. Remove an error ref you filled in a `catch` around `loadFn` or `provider.refresh()`.
- `loadingText` prop on `Grid` and `GridTable` (default `'Loading...'`): the text of the default loader, of the default overlay label and of the load announcement.
- `loaderMode: 'replace' | 'overlay'` prop on `Grid` and `GridTable` (default `'replace'`, today's behaviour). In overlay mode a reload keeps rows and footer on screen under `.grid-overlay`, filled by the new `#overlay="{ loading }"` slot. While there are no rows the loading row shows as before. New optional CSS property `--grid-overlay-bg`; its default is a `color-mix()` of the table background, with a plain `rgba(255, 255, 255, 0.65)` for browsers without `color-mix()`.
- The grid root carries `data-loaded="true"` once the first load has finished (with a result or an error), as a hook for tests and styles. `#table` receives `loaded`, and `GridTable` has a `loaded` prop (default `true`).
- `filterComponents: Record<string, Component>` prop on `Grid`, `GridTable` and `GridSearch` registers your own input per `column.filter.type` for the default filter row. The component receives `filter` and `stateProvider` (type `FilterComponentProps`); a registered `text` or `select` replaces the built-in input. Pass the registry as a plain object (or `shallowRef`, or components wrapped in `markRaw()`): inside `ref({...})` Vue warns that a component was made reactive. Types `FilterComponents` and `FilterComponentProps` are exported.
- Multi-value filters: `InMemoryStateProvider`, `QueryParamsStateProvider` (repeated query param), `HashStateProvider` (repeated hash pair) and `LocalStorageStateProvider` (JSON array) store, persist and restore `string[]` filter values. `ArrayDataProvider` matches such a filter when any of its values matches. The built-in text and select filter inputs show the first value.
- `useFilterField({ multiple: true })` works on `string[]` values (`currentValue`, `localValue`, `setFilter`, `defaultValue`); types `UseFilterFieldReturn`, `UseMultipleFilterFieldOptions`, `UseMultipleFilterFieldReturn` and `FilterValue` are exported.
- `column.footerComponent: (models) => ComponentOptions | null` renders a footer cell as a component (for example a bold total); since 0.5.0 `footer` is plain text. It wins over `footer` on the same column, a column with only `footerComponent` shows the footer row, and when it returns `null` the cell shows the `footer` text. The helper `getFooterComponent(column, models)` is exported next to `getFooterContent`.

### Demo site
- New Elasticsearch Provider example: filter clauses, `alwaysFilters`, `filtersIn: 'query'`, rows built from the buckets of a `composite` aggregation and its cursor in the URL. An in-browser stand-in answers the requests.
- Infinite Scroll example accumulates its pages with `useInfiniteScroll` (`bufferSize: 100`) instead of hand-written windowing.
- Cursor Pagination example renders its Load More button in the Grid's `#pagination` slot, accumulates its pages with `useInfiniteScroll` and keeps the loaded rows on screen while the next page loads.
- Callback Provider example maps the server envelope with `responseAdapter`, dedupes same-tick loads and shows `toQueryParams()` as an export link.
- Loading States example has a "Refresh silently" button.
- Mass Action example uses `useRowSelection()` and `selectionColumn()` instead of its hand-written checkbox column, and gains a "select all on this page" checkbox.

## [0.5.1] - 2026-11-27

### Fixed
- `ScrollPagination` checks the sentinel again when `loading` turns false, so it keeps loading when the sentinel is still in view after a load; before, scrolling stopped until the user scrolled away and back.
- The column filter input shows one focus ring (on `.grid-search-input-wrap`) even when the page has its own global `:focus-visible` outline.

### Demo site
- Infinite Scroll example keeps the visible rows in place when its 100-row window slides forward, so reaching the bottom loads one page instead of jumping.
- Filter inputs show a single focus ring in the demo theme.

## [0.5.0] - 2026-11-27

### Security
- Cell values, `value()` results, column footers and `ComponentOptions.content` are rendered as plain text instead of HTML, so row data can no longer inject markup or script. To render HTML on purpose, return a native element with `props: { innerHTML }` from `column.component` and sanitize the string yourself (see "Changed").

### Changed
- Cells and footers no longer interpret HTML; columns whose `value()`/`footer()` return markup now show it literally. Move such columns to `component: () => ({ is: 'span', props: { innerHTML: trustedHtml } })`.
- `ComponentOptions.content` renders as plain text. To render trusted HTML, pass `props: { innerHTML: html }` on a native element (e.g. `{ is: 'span', props: { innerHTML: html } }`) and sanitize it yourself; `content` and `children` are ignored when `innerHTML` is set.
- `PagePagination` renders `<nav aria-label="Pagination">` with `<button type="button">` controls (`aria-current="page"`, disabled prev/next at the edges, aria-labels "Previous page"/"Next page"). The sort control is `<button type="button" class="grid-sort-link">` instead of `<a href="">`. Class names are unchanged and the default CSS selectors are element-agnostic: custom CSS targeting `a.grid-pagination-*` or `a.grid-sort-link` must drop the `a`.
- The column footer row is rendered inside `<tfoot>` instead of `<tbody>` (class names unchanged). Selectors like `tbody .grid-footer-row` must use `tfoot .grid-footer-row` or `.grid-footer-row`.
- Rows with `onRowClick` and cells with `column.action` get `tabindex="0"` and activate on Enter/Space; rows and cells without handlers are unchanged. Remove any `tabindex` or key handlers you added yourself for the same purpose.
- The default filter row (`GridSearch`) renders one cell per visible column, empty where the column has no filter, so filters sit under their headers. Custom CSS or tests that counted `.grid-search-cell` elements must expect one per visible column.
- `--grid-focus-shadow-color` is now a solid colour used for visible focus outlines (default `#1677ff`; classic/material themes updated). Override it if you relied on the faint 10% glow.
- `--grid-empty-color` default darkened to `#767676` (classic/material themes updated) for 4.5:1 text contrast. Override the variable to keep the old colour.
- `ArrayDataProvider` defaults to an `InMemoryStateProvider` when no `stateProvider` is given, so columns with `filter` show the filter row and filter the data. Pass your own `stateProvider` to persist state elsewhere, or remove `filter` from columns that should not be filterable.
- `ArrayDataProvider.setRows()` replaces only the currently displayed rows inside the dataset and keeps rows on other pages (previously it replaced the whole dataset). Use `setAllItems()` to replace everything.
- `CallbackDataProvider.getStateProvider()` returns a state provider (default `InMemoryStateProvider`) instead of `null`, and `loadFn` now receives `searchParams` from it. If you filtered outside the grid, remove the duplicate filter handling or pass your own `stateProvider`.
- `InMemoryRowStateProvider.entries()` returns row keys with the type they were set with (`'7'` stays a string, `7` stays a number); previously numeric-looking string keys came back as numbers. Remove any workaround that converted `entries()` keys back to strings or relied on numbers for string ids.
- `RouterLike`/`RouteLocation` query values are widened to `string | null | (string | null)[] | undefined`, so a vue-router `Router` is assignable without a cast. Custom `RouterLike` implementations whose `replace()` parameter type is narrower than `RouteLocation` must accept `null` query values.
- `package.json` `exports` lists `types` first, exposes `./package.json`, and declares `sideEffects` for CSS files only so bundlers can tree-shake the JS. Keep importing the CSS files you use.
- Removed the stray optional `vue-router` peer dependency metadata; the library never imports vue-router. No action needed.

### Deprecated
- The `./themes` JS entry (it re-exports the main bundle). Import from the package root instead. Removal planned for 1.0.

### Added
- `#toolbar` slot (props `{ loading }`) renders above the search slot and table; it was declared in the typings but never rendered.
- `CallbackDataProvider` accepts an optional `stateProvider` (default: `new InMemoryStateProvider()`), so Grid shows the filter row.
- Sortable header cells expose `aria-sort` (ascending/descending/none); the default loader has `role="status"`.
- Type exports `ArrayDataProviderConfig`, `SortOrder`, `RouterLike`, `RouteLocation`.
- Releases are published from GitHub Actions with npm provenance (Trusted Publishing).

### Fixed
- `column.value(model, index)` and `column.component(model, index)` receive the real row index instead of always 0.
- A function `label` (`(items) => string`) is rendered (called with the current items) instead of an empty header; `GridColumnHeader` accepts an optional `items` prop.
- Date field values render as an ISO string (`2026-01-02T00:00:00.000Z`) instead of a JSON-quoted string; invalid Dates render empty.
- `<ResetButton>` placed inside `<Grid>` works: Grid provides its data provider and state provider (`useGridDataProvider()` / `useGridState()` return them inside Grid slots).
- A sort stored in the state provider (restored from URL/localStorage or set via `stateProvider.setSort()`/`clearSort()`) is applied to the data provider, reloads the grid (back to page 1) and shows in the header.
- The header sort indicator follows `dataProvider.setSort()` called outside the Grid.
- `ArrayDataProvider` applies the sort stored in its StateProvider on first load, and `getSort()` is reactive so the header indicator follows sorts set outside the Grid.
- `ArrayDataProvider` with a StateProvider no longer empties the grid after a page change (the Grid's stored `page` value is no longer treated as a filter).
- `ArrayDataProvider` pagination totals count only rows matching the active filters, update reactively after `setAllItems()`/`setRows()`, and an out-of-range page is clamped to 1..last page.
- `CallbackDataProvider.load()`/`refresh()` pass the current sort (`sortField`/`sortOrder`) and non-empty state-provider filters (`searchParams`, excluding `page`) to `loadFn`; previously it always received `{ sortOrder: null }`.
- `CallbackDataProvider` uses the `pagination` returned by `loadFn` (`currentPage`, `pageSize`, `totalItems`, `totalPages`) to update the offset pagination state, so the page pager renders. Requires `offsetPaginationFn` to be configured.
- `CallbackDataProvider` ignores responses of superseded requests; only the latest `load()` updates items, pagination and the loading flag.
- `DefaultElasticResponseAdapter` is exported as a value, so `new DefaultElasticResponseAdapter()` works.
- `QueryParamsStateProvider` and `HashStateProvider` follow route changes (initial navigation after construction, back/forward, `router.push`) and re-sync filters and sort.
- Two state writes in the same tick (e.g. sort + page reset, or two grids sharing a router) no longer drop the first one.
- `HashStateProvider` reads hash URLs written by 0.4.x correctly after reload when values contain `&`, `=` or `%` (hash format unchanged); a malformed `%` sequence no longer throws.
- `QueryParamsStateProvider` ignores valueless query params (`?search-name`) and keeps unrelated valueless params on write.
- URL state providers no longer cause an unhandled promise rejection when `router.replace()` rejects (e.g. an aborted or duplicated navigation).
- `LocalStorageStateProvider` no longer throws when the stored entry is invalid JSON or has an unexpected shape; it starts with empty state and overwrites the entry on the next change. No action needed.
- `LocalStorageStateProvider` is SSR-safe and works in memory when `localStorage` is unavailable or access throws (private mode, blocked storage, quota exceeded). No action needed.
- `useFilterField({ lazy: false })` commits every `localValue` edit to the state provider (blank clears the filter); `lazy` was ignored before. Default (lazy) behaviour is unchanged.
- Column `filter.placeholder` (string) is used as the filter input placeholder; falls back to the column label as before.
- Filter inputs and selects in the default filter row have an accessible name ("Filter by &lt;column label&gt;") and no longer carry `size="1"`.
- Filter inputs show a visible focus ring and keep a usable minimum width (6rem) on narrow screens.
- Clickable rows (`onRowClick`) and action cells show a visible keyboard focus ring.
- `--grid-loader-color` sets the loading indicator colour (default unchanged: follows `--grid-empty-color`).
- Sort control and row chevron are at least 24x24px; the pagination summary and scroll-pagination loading text are announced via a polite live region (`role="status"`).
- The pagination summary never shows an inverted or negative range ("Showing 81-47", "-9-0") when the page is out of range or there are no items.
- The undefined-row-key development warning reaches consumers' dev builds (guarded by `process.env.NODE_ENV !== 'production'`) instead of being compiled out of the published bundle.
- Published type declarations are complete again: Grid and the other components keep their typed props, emits and slots instead of collapsing to `any` (vite-plugin-dts upgraded; dangling `__VLS_*` references removed). Projects with `skipLibCheck: false` no longer get errors from this package.

### Demo site
- Version and Vue range are read from `package.json`; brand and Docs links go to the docs root; the API reference lists every Grid prop, slot and event plus a Column table; no dead Discussions link.
- Menu drawer below 960px, visible keyboard focus rings, readable contrast, scrollable API tables and example tabs on mobile, reduced-motion support.
- Meta description, Open Graph and Twitter card tags with a social preview image.
- QueryParams state is restored from the URL on load (router uses the `/vue-datatable/` base and waits for the initial navigation before mounting).
- "HTTP Provider" example uses `CallbackDataProvider` with an async `loadFn` (works on the static site without MSW) and no longer links to non-existent GitHub repositories.
- Infinite-scroll example: search returns results, "Sort by" ascending options work, and sort applies to all 10,000 rows and agrees with the column headers.
- Mass Action "Delete selected" removes exactly the selected rows across pages; Expandable Rows keeps all departments after expand + page change; Customizing "Loading…" shows the `#loader`; the Cursor example uses the keyset API (`CallbackDataProvider` + `setKeysetPagination`).
- InMemory, LocalStorage and MultiState examples have page pagination; form controls have linked labels; status badges meet 4.5:1 contrast; rows in Row Actions are selectable from the keyboard.

## [0.4.4] - 2026-05-21

### Fixed
- Offset pagination state is reactive in `CallbackDataProvider`, `ArrayDataProvider` and `ElasticSearchDataProvider`, so the pagination text updates when the provider changes state during `loadFn` or an external `refresh()`.
- Changing a non-page filter resets the grid to page 1.

## [0.4.3] - 2026-05-15

### Fixed
- `useFilterField` no longer reapplies `defaultValue` after the filter is cleared; `defaultValue` is only the initial value.

## [0.4.2] - 2026-04-27

### Added
- `#headerCell` slot on `<Grid>` (previously only rendered on `<GridTable>`).

### Changed
- The `#searchRow` slot and the default filter row render inside `<thead>` instead of `<tbody>`. Code that walks `tbody` rows sees one fewer row.

## [0.4.1] - 2026-04-26

### Fixed
- The npm tarball no longer ships MSW mocks (`dist/mocks/*`, `dist/mockServiceWorker.js`).

## [0.4.0] - 2026-04-26

### Added
- Expandable rows: mark a column with `expandToggle: true`, handle `@expand` on `<Grid>` and attach children via `DataProvider.setRows()`.
- `RowStateProvider` interface, `InMemoryRowStateProvider` and the `useRowState()` composable for per-row reactive flags (expanded, selected, ...).
- `DataProvider.setRows(rows)` on `ArrayDataProvider`, `CallbackDataProvider` and `ElasticSearchDataProvider`.
- `column.component` receives an optional third `RowContext` argument (`depth`, `rowKey`, `isExpanded`, `isExpandable`, `toggle`, `rowState`).
- Rows carry `data-depth` and `data-row-key` attributes; dev-mode warning when `rowKey` resolves to `undefined`.

## [0.3.0] - 2026-04-26

### Removed
- `<Grid>` no longer exposes `refresh`, `items` or `loading`. Call `dataProvider.refresh()` on the provider you own.
- The `theme` prop and built-in dark-mode default styles. Import a theme file or override the `--grid-*` custom properties.

### Changed
- Text filters commit on Enter or blur instead of on every keystroke.

### Fixed
- Grid state and infinite scroll sync on first paint; scroll pagination loads in both directions and compensates the scroll offset.

## [0.2.0] - 2026-04-22

### Changed
- First release as `@einhasad-vue/datatable-vue` (previously `@grid-vue/grid`), with a rewritten API: explicit `KeysetPaginationState` / `OffsetPaginationState` / `PaginationInfo`, `DataProvider.setKeysetPagination` / `setOffsetPagination` / `getStateProvider`, generic `ComponentOptions<T>` with an `events` map, and nullable `SortState.order`.

### Added
- `CallbackDataProvider`, `ElasticSearchDataProvider`, `ResetButton`, `GridColumnHeader`, `GridSearch`, `useFilterField`, `useGridState` and `useGridDataProvider`.

### Removed
- `HttpDataProvider`, `GridPagination`, `LoadModePagination`, response adapters and the `loadMore` / `hasMore` / `getCurrentPagination` / `setPage` provider methods.
