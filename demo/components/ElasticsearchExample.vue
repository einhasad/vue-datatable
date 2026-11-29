<template>
  <div class="demo-controls">
    <div class="demo-control-group">
      <label for="es-part">Part contains:</label>
      <input
        id="es-part"
        v-model="part"
        type="search"
        class="demo-input"
        data-qa="es-part"
      >
    </div>
    <div class="demo-control-group">
      <label for="es-status">Status:</label>
      <select
        id="es-status"
        v-model="status"
        class="demo-select"
        data-qa="es-status"
      >
        <option value="">
          Any
        </option>
        <option
          v-for="option in ORDER_STATUSES"
          :key="option"
          :value="option"
        >
          {{ option }}
        </option>
      </select>
    </div>
  </div>
  <Grid
    :data-provider="provider"
    :columns="columns"
    row-key-field="part"
  >
    <template #pagination>
      <div class="demo-cursor-pager">
        <span
          class="demo-cursor-pager__total"
          data-qa="es-total"
        >
          {{ totalQuantity }} items ordered
        </span>
        <button
          type="button"
          class="demo-cursor-pager__button"
          data-qa="es-first"
          :disabled="!position?.hasPreviousPage"
          @click="provider.firstCompositePage()"
        >
          First page
        </button>
        <button
          type="button"
          class="demo-cursor-pager__button"
          data-qa="es-next"
          :disabled="!position?.hasNextPage || provider.isLoading()"
          @click="provider.nextCompositePage()"
        >
          Next
        </button>
      </div>
    </template>
  </Grid>
  <details class="demo-request">
    <summary>Request body</summary>
    <pre data-qa="es-request">{{ requestBody }}</pre>
  </details>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import {
  Grid,
  ElasticSearchDataProvider,
  QueryParamsStateProvider,
  useFilterField,
  type Column
} from '@einhasad-vue/datatable-vue'
import { ORDER_STATUSES, searchOrderLines } from '../data/orderSearch'

interface PartTotal {
  part: string
  lines: number
  quantity: number
}

interface PartBucket {
  key: { part: string }
  doc_count: number
  quantity: { value: number }
}

const stateProvider = new QueryParamsStateProvider({ router: useRouter(), prefix: 'es' })

const provider = new ElasticSearchDataProvider<PartTotal>({
  url: '/orders/_search',
  httpClient: (_url, body) => searchOrderLines(body),
  stateProvider,
  pageSize: 0,
  filtersIn: 'query',
  alwaysFilters: [{ term: { cancelled: false } }],
  clauses: {
    status: ElasticSearchDataProvider.termClause('status'),
    part: value => ({ match: { part: value } })
  },
  aggregations: {
    by_part: {
      composite: { size: 5, sources: [{ part: { terms: { field: 'part' } } }] },
      aggs: { quantity: { sum: { field: 'quantity' } } }
    },
    total_quantity: { sum: { field: 'quantity' } }
  },
  compositeCursors: ['by_part'],
  rows: response =>
    (ElasticSearchDataProvider.aggregation<{ buckets: PartBucket[] }>(response, 'by_part')?.buckets ?? [])
      .map(bucket => ({ part: bucket.key.part, lines: bucket.doc_count, quantity: bucket.quantity.value }))
})

const { localValue: part } = useFilterField({ stateProvider, filterName: 'part', lazy: false })
const { localValue: status } = useFilterField({ stateProvider, filterName: 'status', lazy: false })

const position = computed(() => provider.getCompositePagination())
const totalQuantity = computed(() => provider.getAggregation<{ value: number }>('total_quantity')?.value ?? 0)
const requestBody = computed(() => JSON.stringify(provider.getRequestBody(), null, 2))

const columns: Column<PartTotal>[] = [
  { key: 'part', label: 'Part' },
  { key: 'lines', label: 'Order lines' },
  { key: 'quantity', label: 'Quantity' }
]
</script>

<style scoped>
.demo-cursor-pager {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-top: var(--space-3);
}

.demo-cursor-pager__total {
  margin-right: auto;
  font-size: var(--fs-sm);
  color: var(--ink-2);
}

.demo-cursor-pager__button {
  padding: 6px 12px;
  border: 1px solid var(--line);
  border-radius: var(--radius-xs);
  background: var(--surface);
  color: var(--ink-2);
  font: inherit;
  font-size: var(--fs-sm);
  cursor: pointer;
}

.demo-cursor-pager__button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.demo-request {
  margin-top: var(--space-3);
  font-size: var(--fs-sm);
  color: var(--ink-2);
}

.demo-request pre {
  max-height: 320px;
  overflow: auto;
  padding: var(--space-3);
  border: 1px solid var(--line);
  border-radius: var(--radius-xs);
  background: var(--surface);
}
</style>
