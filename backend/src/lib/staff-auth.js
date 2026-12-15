const text = value => String(value ?? '').trim()

export async function loadStaffAccounts() {
  const { query } = await import('../db.js')
  const { rows, fields } = await query(`
    SELECT "ID_Staff", "Email", "Status", "Authority", "FullNameTH", "FullNameEN", "FullNameJP", "NickName", "JobTitle"
    FROM staff_private."MD_Staff"
  `)
  return staffAccountsFromSheet({ columns: fields.map(field => field.name), records: rows })
}

export function staffAccountsFromSheet(sheet) {
  if (!sheet || !['Email', 'Status', 'Authority'].every(field => sheet.columns.includes(field))) {
    throw new Error('MD_Staff requires Email, Status and Authority columns')
  }

  const accounts = new Map()
  for (const { Email, Status, Authority, FullNameTH, FullNameEN, FullNameJP, NickName, ID_Staff, JobTitle } of sheet.records) {
    const email = text(Email).toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue
    if (accounts.has(email)) throw new Error('MD_Staff contains duplicate email addresses')
    if (text(Status).toLowerCase() !== 'available') {
      accounts.set(email, null)
      continue
    }
    const name = [FullNameTH, FullNameEN, FullNameJP, NickName, ID_Staff].map(text).find(Boolean)
    if (!name) throw new Error('An available account in MD_Staff is missing its staff name or ID')
    const authority = text(Authority).toLowerCase()
    const role = ['admin', 'owner'].includes(authority) ? 'admin' : 'staff'
    accounts.set(email, { name, role, nickname: text(NickName), jobTitle: text(JobTitle) })
  }
  return accounts
}

export function sessionProfile({ name, role, nickname, jobTitle }) {
  return nickname === undefined ? { name, role } : { name: nickname, role, jobTitle }
}

export function authorizedGoogleEmail(identity) {
  if (!identity?.sub || identity.email_verified !== true || typeof identity.email !== 'string') return null
  const email = identity.email.toLowerCase()
  return email.endsWith('@gmail.com') || identity.hd ? email : null
}
