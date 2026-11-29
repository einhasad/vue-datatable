<template>
  <Grid
    :data-provider="provider"
    :columns="columns"
    loader-mode="overlay"
  >
    <template #pagination="{ hasMore, loadMore, loading }">
      <button
        v-if="hasMore"
        type="button"
        class="grid-load-more demo-load-more-btn"
        :disabled="loading"
        @click="loadMore"
      >
        {{ loading ? 'Loading...' : 'Load More' }}
      </button>
      <p
        v-else
        class="demo-load-more-end"
        role="status"
      >
        All products loaded
      </p>
    </template>
  </Grid>
</template>

<script setup lang="ts">
import {
  Grid,
  CallbackDataProvider,
  type Column,
} from '@einhasad-vue/datatable-vue'

interface Product {
  id: number
  name: string
  price: string
  category: string
}

const pageSize = 8

const products: Product[] = Array.from({ length: 35 }, (_, i) => ({
  id: i + 1,
  name: `Product ${i + 1}`,
  price: `$${(10 + ((i * 37) % 90) + 0.99).toFixed(2)}`,
  category: ['Electronics', 'Clothing', 'Books', 'Home'][i % 4],
}))

function fetchProductsAfter(lastId: number | null, limit: number): Promise<Product[]> {
  return Promise.resolve(products.filter(p => lastId === null || p.id > lastId).slice(0, limit + 1))
}

let loaded: Product[] = []

const provider = new CallbackDataProvider<Product>({
  loadFn: async (_options, keyset) => {
    const lastId = (keyset?.cursor?.[0] as number | undefined) ?? null
    const fetched = await fetchProductsAfter(lastId, pageSize)
    const page = fetched.slice(0, pageSize)
    loaded = lastId === null ? page : [...loaded, ...page]
    provider.setKeysetPagination({
      cursor: page.length > 0 ? [page[page.length - 1].id] : keyset?.cursor ?? null,
      pageSize,
      hasNextPage: fetched.length > pageSize,
    })
    return { items: loaded }
  },
  keysetPaginationFn: () => {},
})
provider.setKeysetPagination({ cursor: null, pageSize, hasNextPage: false })

const columns: Column<Product>[] = [
  { key: 'id', label: 'ID' },
  { key: 'name', label: 'Product Name' },
  { key: 'price', label: 'Price' },
  { key: 'category', label: 'Category' },
]
</script>

<style scoped>
.demo-load-more-end {
  margin: var(--space-3) 0 0;
  font-size: var(--fs-sm);
  color: var(--ink-3);
  text-align: center;
}
</style>
