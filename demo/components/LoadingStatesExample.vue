<template>
  <div class="demo-controls">
    <div class="demo-control-group">
      <button
        type="button"
        class="ds-btn ds-btn--ghost ds-btn--sm"
        data-action="reload"
        @click="reload"
      >
        Reload
      </button>
      <button
        type="button"
        class="ds-btn ds-btn--ghost ds-btn--sm"
        data-action="silent-refresh"
        @click="refreshSilently"
      >
        Refresh silently
      </button>
    </div>
  </div>

  <Grid
    :data-provider="provider"
    :columns="columns"
    loader-mode="overlay"
  >
    <template #overlay="{ loading }">
      <span
        v-if="loading"
        class="ls-overlay"
      >Refreshing…</span>
    </template>

    <template #pagination="{ pagination, setPage }">
      <PagePagination
        :current-page="pagination.currentPage"
        :total-pages="pagination.totalPages"
        :total-items="pagination.totalItems"
        :items-per-page="pagination.pageSize"
        show-summary
        @page-change="setPage"
      />
    </template>
  </Grid>
</template>

<script setup lang="ts">
import { Grid, CallbackDataProvider, PagePagination, type Column } from '@einhasad-vue/datatable-vue'

interface Invoice {
  id: number
  customer: string
  total: number
  serverRead: number
}

const invoices: Omit<Invoice, 'serverRead'>[] = Array.from({ length: 18 }, (_, i) => ({
  id: 1001 + i,
  customer: ['Acme', 'Globex', 'Initech', 'Umbrella'][i % 4],
  total: 120 + i * 37
}))
let serverReads = 0

function serverDelay(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 600))
}

const provider = new CallbackDataProvider<Invoice>({
  loadFn: async (_options, _keyset, offset) => {
    await serverDelay()
    const pageSize = offset?.pageSize ?? 6
    const page = offset?.page ?? 1
    const serverRead = ++serverReads
    return {
      items: invoices.slice((page - 1) * pageSize, page * pageSize).map(invoice => ({ ...invoice, serverRead })),
      pagination: { currentPage: page, pageSize, totalItems: invoices.length }
    }
  },
  offsetPaginationFn: () => {}
})
provider.setOffsetPagination({ page: 1, pageSize: 6 })

function reload(): void {
  provider.refresh().catch(() => {})
}

function refreshSilently(): void {
  provider.refresh({ silent: true }).catch(() => {})
}

const columns: Column<Invoice>[] = [
  { key: 'id', label: 'Invoice' },
  { key: 'customer', label: 'Customer' },
  { key: 'total', label: 'Total ($)' },
  { key: 'serverRead', label: 'Server read no.' }
]
</script>

<style scoped>
.ls-overlay {
  padding: 6px 14px;
  border: 1px solid var(--line);
  border-radius: var(--radius-xs);
  background: var(--paper);
  color: var(--ink);
  font-size: 13px;
}
</style>
