<template>
  <div class="demo-controls">
    <div class="demo-control-group">
      <label for="scroll-search-main">Search</label>
      <input
        id="scroll-search-main"
        v-model="searchTerm"
        type="search"
        placeholder="Search products..."
        class="demo-input"
        @input="scheduleSearch"
        @keydown.enter="commitSearchNow"
      >
    </div>
    <div class="demo-control-group">
      <label for="scroll-sort-main">Sort by</label>
      <select
        id="scroll-sort-main"
        v-model="sortBy"
        class="demo-select"
      >
        <option
          v-for="option in sortOptions"
          :key="option.value"
          :value="option.value"
        >
          {{ option.label }}
        </option>
      </select>
    </div>
    <p
      class="demo-control-group ds-small ds-muted"
      role="status"
    >
      Total: {{ matchingCount.toLocaleString('en-US') }} products
    </p>
  </div>
  <div
    ref="containerRef"
    class="scroll-container demo-scroll-container"
  >
    <ScrollPagination
      position="top"
      :pagination="pagination"
      :loading="busy"
      @load-earlier="keepRowsInPlace(loadEarlier)"
    >
      <template #loading-text>
        Loading earlier products...
      </template>
    </ScrollPagination>
    <Grid
      :data-provider="dataProvider"
      :columns="productColumns"
    />
    <ScrollPagination
      :pagination="pagination"
      :loading="busy"
      @load-more="keepRowsInPlace(loadMore)"
    >
      <template #loading-text>
        Loading more products...
      </template>
      <template #end-text>
        No more products
      </template>
    </ScrollPagination>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  CallbackDataProvider,
  Grid,
  QueryParamsStateProvider,
  ScrollPagination,
  useFilterField,
  useInfiniteScroll,
  type Column
} from '@einhasad-vue/datatable-vue'
import { createProductCatalog, type Product } from '../data/products'

const PAGE_SIZE = 50
const BUFFER_SIZE = 100
const SEARCH_DEBOUNCE_MS = 300

const catalog = createProductCatalog(10_000)
const stateProvider = new QueryParamsStateProvider({ router: useRouter(), prefix: 'scroll' })

const productProvider = new CallbackDataProvider<Product>({
  stateProvider,
  loadFn: ({ sortField, sortOrder, searchParams }, _keyset, offset) => {
    const matching = catalog.query({ search: String(searchParams?.q ?? ''), sortField, sortOrder })
    const page = offset?.page ?? 1
    return Promise.resolve({
      items: matching.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
      pagination: { totalItems: matching.length }
    })
  },
  offsetPaginationFn: () => {}
})

const { dataProvider, pagination, loading, loadingMore, loadMore, loadEarlier, skipped } = useInfiniteScroll(
  productProvider,
  { mode: 'offset', pageSize: PAGE_SIZE, bufferSize: BUFFER_SIZE }
)

const busy = computed(() => loading.value || loadingMore.value)
const matchingCount = computed(() => productProvider.getOffsetPagination()?.totalItems ?? catalog.size)

const containerRef = ref<HTMLElement | null>(null)

watch(loading, (startsOver) => {
  if (startsOver && containerRef.value) containerRef.value.scrollTop = 0
})

async function keepRowsInPlace(move: () => Promise<void>): Promise<void> {
  const container = containerRef.value
  const scrollTopBefore = container?.scrollTop ?? 0
  const rowHeight = container?.querySelector('.grid-row')?.getBoundingClientRect().height ?? 0
  const skippedBefore = skipped.value

  await move()
  await nextTick()

  const rowsMoved = skipped.value - skippedBefore
  if (container && rowsMoved !== 0) {
    container.scrollTop = scrollTopBefore - rowsMoved * rowHeight
  }
}

const { localValue: searchTerm, commit: commitSearch } = useFilterField({ stateProvider, filterName: 'q' })
let searchTimer: ReturnType<typeof setTimeout> | undefined

function scheduleSearch(): void {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(commitSearch, SEARCH_DEBOUNCE_MS)
}

function commitSearchNow(): void {
  clearTimeout(searchTimer)
  commitSearch()
}

onBeforeUnmount(() => clearTimeout(searchTimer))

const sortOptions = [
  { value: '', label: 'Default (ID)' },
  { value: 'name', label: 'Name (A-Z)' },
  { value: '-name', label: 'Name (Z-A)' },
  { value: 'price', label: 'Price (low-high)' },
  { value: '-price', label: 'Price (high-low)' },
  { value: 'rating', label: 'Rating (low-high)' },
  { value: '-rating', label: 'Rating (high-low)' }
]

const sortBy = computed({
  get: () => {
    const sort = stateProvider.state.sort
    if (!sort?.order) return ''
    return sort.order === 'desc' ? `-${sort.field}` : sort.field
  },
  set: (value: string) => {
    if (!value) {
      stateProvider.clearSort()
    } else if (value.startsWith('-')) {
      stateProvider.setSort(value.slice(1), 'desc')
    } else {
      stateProvider.setSort(value, 'asc')
    }
  }
})

function ratingColor(rating: number): string {
  if (rating >= 4.5) return '#2D6A45'
  if (rating >= 4) return '#8A5A00'
  return '#B42318'
}

const productColumns: Column<Product>[] = [
  { key: 'id', label: 'ID', sort: 'id' },
  { key: 'name', label: 'Product Name', sort: 'name' },
  { key: 'category', label: 'Category', sort: 'category' },
  { key: 'price', label: 'Price', sort: 'price', value: (product) => `$${product.price.toFixed(2)}` },
  {
    key: 'rating',
    label: 'Rating',
    sort: 'rating',
    component: (product) => ({
      is: 'span',
      props: { style: { color: ratingColor(product.rating), fontWeight: 'bold' } },
      content: product.rating.toFixed(1)
    })
  },
  { key: 'stock', label: 'Stock', sort: 'stock', value: (product) => product.stock.toLocaleString('en-US') },
  { key: 'sku', label: 'SKU' }
]
</script>
