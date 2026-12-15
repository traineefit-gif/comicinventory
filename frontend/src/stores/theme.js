// Light/dark theme. Follows the device setting until the user picks one with the button.
import { ref } from 'vue'
import { preference, setPreference } from '../utils/preferences.js'

const KEY = 'theme'
const mq = window.matchMedia('(prefers-color-scheme: dark)')

const stored = () => { const v = preference(KEY); return v === 'dark' || v === 'light' ? v : null }
const resolve = () => stored() ?? (mq.matches ? 'dark' : 'light')

export const theme = ref(resolve())

export function applyTheme() {
  theme.value = resolve()
  document.documentElement.dataset.theme = theme.value
}

export function toggleTheme() {
  const next = theme.value === 'dark' ? 'light' : 'dark'
  // choosing the same theme as the device goes back to "automatic"
  setPreference(KEY, (next === 'dark') === mq.matches ? null : next)
  fadeThen(applyTheme)
}

let fadeTimer
function fadeThen(fn) {
  const root = document.documentElement
  root.classList.add('theme-fading')
  fn()
  clearTimeout(fadeTimer)
  fadeTimer = setTimeout(() => root.classList.remove('theme-fading'), 700)
}

const onDeviceThemeChange = () => fadeThen(applyTheme)
mq.addEventListener('change', onDeviceThemeChange)
if (import.meta.hot) import.meta.hot.dispose(() => {
  clearTimeout(fadeTimer)
  document.documentElement.classList.remove('theme-fading')
  mq.removeEventListener('change', onDeviceThemeChange)
})
