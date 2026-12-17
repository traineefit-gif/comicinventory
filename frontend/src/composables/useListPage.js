import { preference, setPreference } from '../utils/preferences.js'
import { computed, ref, watch } from 'vue'
import { search } from '@/stores/search.js'
import { useLoader } from '@/composables/useLoader.js'

// Shared state of the paginated list pages (books, cards, sets, locations):
// sort / status tab / page / grid-or-list view, reloading when a list filter changes.
export function useListPage({ fetcher, limit, sort: defaultSort, viewKey, status: defaultStatus = 'all', searchTerm = search }) {
  const sort = ref(defaultSort)
  const status = ref(defaultStatus)
  const page = ref(1)
  const zone = ref('all')
  const view = ref(preference(viewKey) === 'list' ? 'list' : 'grid')

  const loader = useLoader((signal) => fetcher({ search: searchTerm.value, sort: sort.value, page: page.value, limit, status: status.value, zone: zone.value }, signal))
  const items = computed(() => loader.data.value?.items ?? [])
  const total = computed(() => loader.data.value?.total ?? 0)
  const counts = ref(null)
  const pages = computed(() => Math.max(1, Math.ceil(total.value / limit)))

  watch(loader.data, (d) => {
    if (d?.counts) counts.value = d.counts
    if (d && page.value > pages.value) {
      page.value = pages.value
      loader.load()
    }
  })
  watch(view, (v) => setPreference(viewKey, v))
  watch(searchTerm, () => { page.value = 1; loader.load(250) })

  loader.load()
  return {
    sort, status, zone, page, view, counts, items, total, pages, loader, state: loader.status,
    reload: () => loader.load(),
    setSort(v) { sort.value = v; page.value = 1; loader.load() },
    setZone(v) { zone.value = v; page.value = 1; loader.load() },
    setStatus(v) { status.value = v; page.value = 1; loader.load() },
    setPage(p) { page.value = p; loader.load() },
  }
}
