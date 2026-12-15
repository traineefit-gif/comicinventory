export const ISBN_RE = /^([0-9]{13}|[0-9]{9}[0-9X])$/
export const normIsbn = value => value.replace(/[\s-]/g, '').toUpperCase()
