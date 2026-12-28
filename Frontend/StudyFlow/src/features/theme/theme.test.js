import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  localStorage.clear()
  vi.unstubAllGlobals()
  vi.resetModules()
})

it('persists explicit themes and follows the system preference', async () => {
  let change
  const media = { matches: false, addEventListener: (_, listener) => { change = listener } }
  vi.stubGlobal('matchMedia', () => media)
  const { setThemePreference } = await import('./theme')
  expect(document.documentElement.dataset.theme).toBe('light')
  setThemePreference('dark')
  expect(localStorage.getItem('studyflow-theme')).toBe('dark')
  expect(document.documentElement.dataset.theme).toBe('dark')
  setThemePreference('system')
  media.matches = true
  change()
  expect(document.documentElement.dataset.theme).toBe('dark')
  vi.resetModules()
  await import('./theme')
  expect(document.documentElement.dataset.theme).toBe('dark')
})
