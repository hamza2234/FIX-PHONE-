import {useEffect, useSyncExternalStore} from 'react'
import {useIsFocused} from '@react-navigation/native'

/**
 * Screens that need the full window width (the PhoneX boards) ask the web
 * shell to drop both sidebars while they are focused. A module-level store
 * keeps the request out of the navigation tree, so any screen can raise it
 * without threading props through every navigator.
 */
let immersive = false
const listeners = new Set<() => void>()

function setImmersive(value: boolean) {
  if (immersive === value) return
  immersive = value
  listeners.forEach(listener => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useDesktopImmersive(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => immersive,
    () => false,
  )
}

/** Hides the desktop sidebars for as long as the calling screen is focused. */
export function useDesktopImmersiveScreen() {
  const isFocused = useIsFocused()
  useEffect(() => {
    if (!isFocused) return
    setImmersive(true)
    return () => setImmersive(false)
  }, [isFocused])
}
