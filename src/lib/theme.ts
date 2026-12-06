import { useLayoutEffect, useState } from 'react'

export type ThemePreference = 'system' | 'light' | 'dark'

const storageKey = 'coachconnect-theme'

function readPreference(): ThemePreference {
  try {
    const saved = window.localStorage.getItem(storageKey)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    // The theme can still be changed for this visit when storage is unavailable.
  }
  return 'system'
}

export function useTheme() {
  const [preference, setPreference] = useState(readPreference)

  useLayoutEffect(() => {
    const system = window.matchMedia?.('(prefers-color-scheme: dark)')
    const root = document.documentElement
    const updateTheme = () => {
      root.dataset.theme = preference === 'system' ? (system?.matches ? 'dark' : 'light') : preference
      const background = getComputedStyle(root).getPropertyValue('--bg').trim()
      if (background) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', background)
    }

    updateTheme()
    if (preference === 'system' && system) {
      system.addEventListener('change', updateTheme)
      return () => system.removeEventListener('change', updateTheme)
    }
  }, [preference])

  function changePreference(next: ThemePreference) {
    setPreference(next)
    try {
      window.localStorage.setItem(storageKey, next)
    } catch {
      // Keep using the selected theme in memory.
    }
  }

  return [preference, changePreference] as const
}
