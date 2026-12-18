const pad = (n) => String(n).padStart(2, '0')
export const fmtDateTime = (iso) => { const d = new Date(iso); return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}` }
export const fmtDay = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const today = () => dayKey(new Date())
export const num = (n) => Number(n ?? 0).toLocaleString()
export const baht = (n) => '฿' + Number(n ?? 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
export const fmtYmdHm = (iso) => { const d = new Date(iso); return `${dayKey(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}` }
