// History rows store the staff name as it was when they were written (the account's first name field,
// see staff-auth.js). For display, that name maps to the person's nickname in MD_Staff.
// A name shared by two people with different nicknames is left as it is. Cached for a minute per instance.
const TTL = 60_000
const text = (value) => String(value ?? '').trim()
let cache = null
let loadedAt = 0

export function nicknameMap(records) {
  const found = new Map()
  for (const r of records) {
    const name = [r.FullNameTH, r.FullNameEN, r.FullNameJP, r.NickName, r.ID_Staff].map(text).find(Boolean)
    const nick = text(r.NickName)
    if (!name || !nick || nick === name) continue
    found.set(name, found.has(name) && found.get(name) !== nick ? null : nick)
  }
  return new Map([...found].filter(([, nick]) => nick))
}

export async function staffNicknames() {
  if (cache && Date.now() - loadedAt < TTL) return cache
  try {
    const { query } = await import('../db.js')
    const { rows } = await query(`SELECT "FullNameTH", "FullNameEN", "FullNameJP", "NickName", "ID_Staff" FROM staff_private."MD_Staff"`)
    cache = nicknameMap(rows)
    loadedAt = Date.now()
  } catch {
    cache = cache ?? new Map() // the directory is unreachable: show the stored names
  }
  return cache
}

// Stored names whose nickname contains the search text, so searching "Nong" finds that person's rows.
export const namesForNickname = (map, term) => {
  const t = term.toLowerCase()
  return [...map].filter(([, nick]) => nick.toLowerCase().includes(t)).map(([name]) => name)
}

// Replace a name field with the nickname and keep the stored name beside it (field + '_name').
export function withNickname(map, row, ...fields) {
  for (const f of fields) {
    if (!row[f]) continue
    row[f + '_name'] = row[f]
    row[f] = map.get(row[f]) ?? row[f]
  }
  return row
}
