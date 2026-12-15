import { shallowRef } from 'vue'
import { search } from './search.js'

export const user = shallowRef(null)
export const sessionChannel = typeof BroadcastChannel === 'function' ? new BroadcastChannel('inventory-session') : null
if (import.meta.hot) import.meta.hot.dispose(() => sessionChannel?.close())

export function clearSession() {
  user.value = null
  search.value = ''
}
