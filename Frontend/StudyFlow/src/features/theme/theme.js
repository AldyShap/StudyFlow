import { useSyncExternalStore } from 'react'

const KEY = 'studyflow-theme'
const choices = ['light', 'dark', 'system']
const listeners = new Set()
let preference = 'system'
try {
  const stored = window.localStorage.getItem(KEY)
  if (choices.includes(stored)) preference = stored
} catch { /* Storage may be unavailable. */ }

const media = window.matchMedia?.('(prefers-color-scheme: dark)')
function applyTheme() {
  document.documentElement.dataset.theme = preference === 'system' ? (media?.matches ? 'dark' : 'light') : preference
}
applyTheme()
media?.addEventListener('change', applyTheme)
window.addEventListener('storage', (event) => {
  if (event.key !== KEY) return
  preference = choices.includes(event.newValue) ? event.newValue : 'system'
  applyTheme()
  listeners.forEach((listener) => listener())
})

export function setThemePreference(value) {
  if (!choices.includes(value)) return
  preference = value
  try { window.localStorage.setItem(KEY, value) } catch { /* Keep the in-memory choice. */ }
  applyTheme()
  listeners.forEach((listener) => listener())
}

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useThemePreference() {
  return useSyncExternalStore(subscribe, () => preference, () => 'system')
}
