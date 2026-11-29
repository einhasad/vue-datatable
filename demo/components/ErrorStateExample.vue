<template>
  <div class="demo-controls">
    <label class="es-switch">
      <input
        v-model="serverDown"
        type="checkbox"
        data-action="server-down"
      >
      <span>Server is down</span>
    </label>
  </div>

  <Grid
    :data-provider="provider"
    :columns="columns"
  >
    <template #error="{ error, retry }">
      <div class="es-error">
        <span>Could not load the orders: {{ error.message }}</span>
        <button
          type="button"
          class="ds-btn ds-btn--outline ds-btn--sm"
          data-action="retry"
          @click="retry"
        >
          Try again
        </button>
      </div>
    </template>
  </Grid>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { Grid, CallbackDataProvider, type Column } from '@einhasad-vue/datatable-vue'

interface Order {
  id: number
  customer: string
  status: string
}

const orders: Order[] = [
  { id: 501, customer: 'Acme', status: 'Paid' },
  { id: 502, customer: 'Globex', status: 'Pending' },
  { id: 503, customer: 'Initech', status: 'Paid' },
  { id: 504, customer: 'Umbrella', status: 'Refunded' }
]

const serverDown = ref(false)

const provider = new CallbackDataProvider<Order>({
  loadFn: ({ sortField, sortOrder }) => {
    if (serverDown.value) return Promise.reject(new Error('503 Service Unavailable'))
    const field = (sortField ?? 'id') as keyof Order
    const direction = sortOrder === 'desc' ? -1 : 1
    const items = [...orders].sort((a, b) => String(a[field]).localeCompare(String(b[field]), undefined, { numeric: true }) * direction)
    return Promise.resolve({ items })
  }
})

const columns: Column<Order>[] = [
  { key: 'id', label: 'Order', sort: 'id' },
  { key: 'customer', label: 'Customer', sort: 'customer' },
  { key: 'status', label: 'Status' }
]
</script>

<style scoped>
.es-switch {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  font-size: var(--fs-sm);
  color: var(--ink-2);
  cursor: pointer;
}

.es-error {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
  padding: 10px 14px;
  border-radius: var(--radius-xs);
  background: var(--danger-soft);
  color: var(--danger-ink);
  font-size: var(--fs-sm);
}
</style>
