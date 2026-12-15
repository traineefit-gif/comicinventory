// Keep the original order if a changing list returns the same row on adjacent pages.
export async function collectPages(fetchPage, params, signal) {
  const first = await fetchPage({ ...params, page: 1 }, signal)
  const items = new Map(first.items.map(row => [row.id, row]))
  const pages = Math.ceil(first.total / params.limit)
  for (let page = 2; page <= pages; page++) {
    signal?.throwIfAborted()
    const next = await fetchPage({ ...params, page }, signal)
    for (const row of next.items) items.set(row.id, row)
  }
  return [...items.values()]
}
