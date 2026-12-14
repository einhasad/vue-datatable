<template>
  <div
    class="grid-scroll-pagination"
    :class="`grid-scroll-pagination--${position}`"
    role="status"
    aria-live="polite"
  >
    <div
      v-if="canLoad"
      ref="sentinelRef"
      class="grid-scroll-sentinel"
    />
    <div
      v-if="loading"
      class="grid-scroll-loading"
    >
      <slot name="loading-text">
        {{ position === 'top' ? 'Loading earlier...' : 'Loading more...' }}
      </slot>
    </div>
    <div
      v-else-if="!canLoad && position === 'bottom'"
      class="grid-scroll-end"
    >
      <slot name="end-text">
        No more items
      </slot>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { nearestScrollableAncestor } from './scrollRoot'

export interface ScrollPaginationInfo {
  hasMore: () => boolean
  hasEarlier?: () => boolean
}

const props = withDefaults(defineProps<{
  pagination: ScrollPaginationInfo | null
  loading?: boolean
  position?: 'top' | 'bottom'
  root?: HTMLElement | 'auto' | null
  rootMargin?: string
}>(), {
  loading: false,
  position: 'bottom',
  root: null,
  rootMargin: '100px'
})

const emit = defineEmits<{
  'loadMore': []
  'loadEarlier': []
}>()

const sentinelRef = ref<HTMLElement | null>(null)
let observer: IntersectionObserver | null = null

const canLoad = computed(() => {
  if (!props.pagination) return false
  return props.position === 'top'
    ? !!props.pagination.hasEarlier?.()
    : props.pagination.hasMore()
})

function handleIntersection(entries: IntersectionObserverEntry[]): void {
  if (!entries.some(entry => entry.isIntersecting) || !canLoad.value || props.loading) return
  // Branch the emit instead of `emit(cond ? 'a' : 'b')`: defineEmits produces
  // discriminated overloads ((evt: 'loadMore') | (evt: 'loadEarlier')), so a
  // unioned argument matches neither overload.
  if (props.position === 'top') {
    emit('loadEarlier')
  } else {
    emit('loadMore')
  }
}

function observedRoot(sentinel: HTMLElement): Element | null {
  return props.root === 'auto' ? nearestScrollableAncestor(sentinel) : props.root
}

function attach(): void {
  if (!sentinelRef.value || observer) return
  observer = new IntersectionObserver(handleIntersection, {
    root: observedRoot(sentinelRef.value),
    rootMargin: props.rootMargin
  })
  observer.observe(sentinelRef.value)
}

function detach(): void {
  if (!observer) return
  observer.disconnect()
  observer = null
}

// onMounted handles the case where the sentinel is rendered at mount
// (canLoad already true). watch handles the case where canLoad flips later
// — critical for position="top", which only shows the sentinel after the
// window has slid forward.
onMounted(attach)
watch([sentinelRef, () => props.root, () => props.rootMargin], () => {
  detach()
  attach()
})
watch(() => props.loading, (loading) => {
  if (loading || !observer || !sentinelRef.value) return
  observer.unobserve(sentinelRef.value)
  observer.observe(sentinelRef.value)
})
onBeforeUnmount(detach)
</script>

<style scoped>
.grid-scroll-sentinel {
  height: 1px;
  width: 100%;
}
</style>
