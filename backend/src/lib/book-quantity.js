// ---- set a book's total on hand (edit form, stock count) ----
// A change is applied to the shelf holding the most copies (a decrease spills over to the next shelves) and logged
// as a receive / issue movement so the history adds up. The first count of a book that was never counted
// (no stock row, or only empty ones) just records the number: nothing was received or issued.
export async function setQuantity(c, id, quantity, note, operator) {
  const shelves = (await c.query(
    `SELECT id, location_id, quantity_on_hand AS raw, coalesce(quantity_on_hand, 0) AS q FROM "TD_book_inventory" WHERE book_id = $1
      ORDER BY quantity_on_hand DESC NULLS LAST, id FOR UPDATE`, [id])).rows
  const counted = shelves.some((r) => r.raw != null)
  const before = counted ? shelves.reduce((s, r) => s + r.q, 0) : null
  if (!counted) {
    if (shelves[0]) await c.query('UPDATE "TD_book_inventory" SET quantity_on_hand = $1, updated_at = now() WHERE id = $2', [quantity, shelves[0].id])
    else await c.query('INSERT INTO "TD_book_inventory" (book_id, location_id, quantity_on_hand) VALUES ($1, NULL, $2)', [id, quantity])
    return { before, after: quantity }
  }
  const delta = quantity - before
  if (!delta) return { before, after: quantity }
  if (delta > 0) {
    const top = shelves[0]
    await c.query('UPDATE "TD_book_inventory" SET quantity_on_hand = $1, updated_at = now() WHERE id = $2', [top.q + delta, top.id])
    await c.query(
      `INSERT INTO "TD_stock_movements" (activity, book_id, quantity, to_location_id, note, operator) VALUES ('receive', $1, $2, $3, $4, $5)`,
      [id, delta, top.location_id, note, operator])
    return { before, after: quantity }
  }
  let left = -delta
  for (const s of shelves) {
    if (!left) break
    const take = Math.min(left, s.q)
    if (!take) continue
    await c.query('UPDATE "TD_book_inventory" SET quantity_on_hand = $1, updated_at = now() WHERE id = $2', [s.q - take, s.id])
    await c.query(
      `INSERT INTO "TD_stock_movements" (activity, book_id, quantity, from_location_id, purpose, note, operator) VALUES ('issue', $1, $2, $3, 'other', $4, $5)`,
      [id, take, s.location_id, note, operator])
    left -= take
  }
  return { before, after: quantity }
}

