import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'

export function configureTestLogin() {
  const key = randomBytes(32).toString('base64url')
  Object.assign(process.env, {
    GOOGLE_CLIENT_ID: '', SESSION_DB_PATH: ':memory:',
    AUTH_USERS: JSON.stringify([{ name: 'Test operator', role: 'staff', hash: createHash('sha256').update(key).digest('hex') }]),
  })
  return async server => {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/session`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Inventory': '1' }, body: JSON.stringify({ key }),
    })
    assert.equal(response.status, 200)
    await response.json()
    return response.headers.get('set-cookie').split(';')[0]
  }
}
