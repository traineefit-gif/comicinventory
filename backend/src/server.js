import { app, closeAccess } from './app.js'
import { pool } from './db.js'
import { HOST, PORT } from './config.js'

const server = app.listen(PORT, HOST, () => console.log('Inventory API listening on port', PORT))
function close() {
  server.close(async () => {
    closeAccess()
    await pool.end()
    process.exitCode = 0
  })
}
process.once('SIGTERM', close)
process.once('SIGINT', close)
