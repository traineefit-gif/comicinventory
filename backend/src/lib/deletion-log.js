// One line in TD_deletion_log, written inside the delete's own transaction (c) before the rows go.
export async function logDeletion(c, { type, id, name, code, quantity, locations, movements, snapshot, by }) {
  await c.query(
    `INSERT INTO "TD_deletion_log" (item_type, item_id, name, code, quantity, locations, movements, snapshot, deleted_by)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [type, id, name || `#${id}`, code || null, quantity ?? null, locations || null, movements ?? 0, JSON.stringify(snapshot), by || 'unknown'],
  )
}
