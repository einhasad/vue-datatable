import { computed, onMounted, onUpdated, ref, type ComputedRef, type Ref } from 'vue'

const OWN_LIVE_REGION = '[role="alert"], [role="status"], [aria-live="assertive"], [aria-live="polite"]'

interface SingleLiveRegion {
  region: Ref<HTMLElement | null>
  role: ComputedRef<'alert' | undefined>
}

export function useSingleLiveRegion(): SingleLiveRegion {
  const region = ref<HTMLElement | null>(null)
  const contentAnnouncesItself = ref(false)

  function lookForLiveContent(): void {
    contentAnnouncesItself.value = Boolean(region.value?.querySelector(OWN_LIVE_REGION))
  }

  onMounted(lookForLiveContent)
  onUpdated(lookForLiveContent)

  return { region, role: computed(() => (contentAnnouncesItself.value ? undefined : 'alert')) }
}
