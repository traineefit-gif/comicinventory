// Merge series that are the same series typed twice ("Dragonball" / "Dragon Ball", "マギ" spacing, case).
// Two series count as one only when all three names (jp, en, th) are equal after seriesKey, an empty name only
// matching an empty one, so spin-offs, novels and fan books (another name somewhere) are never merged.
// Per group the series with the most books is kept, the books move to it and the rest go.
//
//   node --env-file=.env scripts/merge-series.js          dry run: shows the plan, changes nothing
//   node --env-file=.env scripts/merge-series.js --apply  merges in one transaction
import pg from 'pg'
import { databaseConfig } from '../src/database-config.js'
import { seriesKey } from '../src/lib/series-match.js'

const apply = process.argv.includes('--apply')
const FIELDS = ['title_jp', 'title_en', 'title_th']
const client = new pg.Client(databaseConfig())
await client.connect()
try {
  await client.query('SET search_path TO "DB_comic_inventory"')
  await client.query('BEGIN')
  const sets = (await client.query(`SELECT s.id, s.title_jp, s.title_en, s.title_th,
      (SELECT count(*)::int FROM "MD_books" b WHERE b.book_set_id = s.id) AS books
     FROM "MD_book_sets" s ORDER BY s.id FOR UPDATE`)).rows
  const groups = new Map()
  for (const s of sets) {
    const key = FIELDS.map((f) => seriesKey(s[f])).join('|')
    if (!key.replaceAll('|', '')) continue
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(s)
  }
  const plan = [...groups.values()].filter((g) => g.length > 1)
    .map((g) => { const [keep, ...drop] = [...g].sort((a, b) => b.books - a.books || Number(a.id) - Number(b.id)); return { keep, drop } })

  const line = (s) => `#${s.id} (${s.books} เล่ม) ${s.title_jp || '-'} | ${s.title_en || '-'} | ${s.title_th || '-'}`
  let moved = 0
  for (const { keep, drop } of plan) {
    console.log('keep ' + line(keep) + drop.map((d) => '\n  <- ' + line(d)).join(''))
    const ids = drop.map((d) => d.id)
    moved += (await client.query('UPDATE "MD_books" SET book_set_id = $1 WHERE book_set_id = ANY($2::bigint[])', [keep.id, ids])).rowCount
    await client.query('DELETE FROM "MD_book_sets" WHERE id = ANY($1::bigint[])', [ids])
  }
  const removed = plan.reduce((n, p) => n + p.drop.length, 0)
  console.log(`\n${plan.length} groups, ${removed} series merged away, ${moved} books moved, ${sets.length} -> ${sets.length - removed} series`)
  await client.query(apply ? 'COMMIT' : 'ROLLBACK')
  console.log(apply ? 'Applied.' : 'Dry run: rolled back, nothing changed. Run with --apply to merge.')
} catch (e) {
  await client.query('ROLLBACK').catch(() => {})
  console.error('Merge failed, nothing changed:', e.message)
  process.exitCode = 1
} finally {
  await client.end()
}
