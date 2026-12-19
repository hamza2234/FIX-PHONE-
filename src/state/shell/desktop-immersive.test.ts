import {act, renderHook} from '@testing-library/react-native'

import {
  useDesktopImmersive,
  useDesktopImmersiveScreen,
} from './desktop-immersive'

let mockFocused = true

jest.mock('@react-navigation/native', () => ({
  useIsFocused: () => mockFocused,
}))

describe('desktop immersive mode', () => {
  beforeEach(() => {
    mockFocused = true
  })

  it('starts hidden', () => {
    const {result} = renderHook(() => useDesktopImmersive())
    expect(result.current).toBe(false)
  })

  it('hides the sidebars while a board is focused and restores them after', () => {
    const immersive = renderHook(() => useDesktopImmersive())
    const screen = renderHook(() => useDesktopImmersiveScreen())
    expect(immersive.result.current).toBe(true)

    act(() => screen.unmount())
    expect(immersive.result.current).toBe(false)
  })

  it('keeps the sidebars hidden when switching between two boards', () => {
    const immersive = renderHook(() => useDesktopImmersive())
    const compat = renderHook(() => useDesktopImmersiveScreen())
    const schematics = renderHook(() => useDesktopImmersiveScreen())
    expect(immersive.result.current).toBe(true)

    act(() => compat.unmount())
    expect(immersive.result.current).toBe(true)

    act(() => schematics.unmount())
    expect(immersive.result.current).toBe(false)
  })

  it('ignores a blurred board', () => {
    mockFocused = false
    const immersive = renderHook(() => useDesktopImmersive())
    renderHook(() => useDesktopImmersiveScreen())
    expect(immersive.result.current).toBe(false)
  })
})
