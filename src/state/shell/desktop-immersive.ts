import {useEffect, useSyncExternalStore} from 'react'
import {useIsFocused} from '@react-navigation/native'

/**
 * Screens that need the full window width (the PhoneX boards) ask the web
 * shell to drop both sidebars while they are focused. A module-level store
 * keeps the request out of the navigation tree, so any screen can raise it
 * without threading props through every navigator.
 *
 * The count, not a boolean, because switching between two boards blurs one
 * screen and focuses the other: their effects can run in either order, and a
 * boolean would let the late cleanup cancel the new screen's request.
 */
let focusedScreens = 0
const listeners = new Set<() => void>()

function emit() {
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
    () => focusedScreens > 0,
    () => false,
  )
}

/** Hides the desktop sidebars for as long as the calling screen is focused. */
export function useDesktopImmersiveScreen() {
  const isFocused = useIsFocused()
  useEffect(() => {
    if (!isFocused) return
    focusedScreens++
    emit()
    return () => {
      focusedScreens--
      emit()
    }
  }, [isFocused])
}
