import { createHash, randomBytes } from 'node:crypto'

if (!process.stdout.isTTY) throw new Error('Generate access keys only in a private interactive terminal')
const key = randomBytes(32).toString('base64url')
console.log('Private access key (save in your password manager):', key)
console.log('AUTH_USERS hash:', createHash('sha256').update(key).digest('hex'))
