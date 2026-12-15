import { fileURLToPath } from 'node:url'
import readWorkbook from 'read-excel-file/node'

const defaultWorkbook = fileURLToPath(new URL('../../../DB_Staff.xlsx', import.meta.url))

export async function loadStaffWorkbook(path = process.env.STAFF_XLSX_PATH || defaultWorkbook) {
  let sheets
  try {
    sheets = await readWorkbook(path)
  } catch {
    throw new Error('Cannot read the configured staff workbook')
  }
  return staffWorkbookFromSheets(sheets)
}

export function staffWorkbookFromSheets(sheets) {
  return new Map(sheets.map(({ sheet, data }) => {
    const [header = [], ...rows] = data
    const fields = header.flatMap((cell, index) => {
      const name = String(cell ?? '').trim()
      // The legacy password remains in the original file and is never used by Google sign-in.
      return name && name.toLowerCase() !== 'password' ? [{ name, index }] : []
    })
    const columns = fields.map(field => field.name)
    if (new Set(columns).size !== columns.length) throw new Error('Staff workbook contains duplicate column headers')

    const records = rows
      .filter(row => fields.some(({ index }) => row[index] != null && row[index] !== ''))
      .map(row => Object.fromEntries(fields.map(({ name, index }) => [name, row[index] ?? null])))

    return [sheet, { columns, records }]
  }))
}
