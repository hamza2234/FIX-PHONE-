import AsyncStorage from '@react-native-async-storage/async-storage'
import {createContext, useContext, useEffect, useMemo, useState} from 'react'

export type ThemeId = 'default' | 'tech' | 'lux'

export interface AppTheme {
  id: ThemeId
  label: string
  hint: string
  accent: string
  accent2: string
  /** شكل أيقونات شريط التنقل السفلي. */
  icons: 'classic' | 'tech' | 'lux'
  /** شكل مؤشر التبويب النشط. */
  indicator: 'classic' | 'pill' | 'glow'
}

export const APP_THEMES: AppTheme[] = [
  {
    id: 'default',
    label: 'افتراضي',
    hint: 'شكل التطبيق الحالي',
    accent: '#4D8DFF',
    accent2: '#2EE6A8',
    icons: 'classic',
    indicator: 'classic',
  },
  {
    id: 'tech',
    label: 'تكنو',
    hint: 'خطوط حادة، أزرق سماوي وبنفسجي',
    accent: '#22D3EE',
    accent2: '#6D5EF8',
    icons: 'tech',
    indicator: 'pill',
  },
  {
    id: 'lux',
    label: 'فخم',
    hint: 'ذهبي وبنفسجي على كل الشاشات',
    accent: '#D4A437',
    accent2: '#A855F7',
    icons: 'lux',
    indicator: 'glow',
  },
]

const STORAGE_KEY = 'phonex_app_theme'

const ThemeContext = createContext<{
  theme: AppTheme
  setTheme: (id: ThemeId) => void
}>({theme: APP_THEMES[0], setTheme: () => {}})

export function PhoneXThemeProvider({children}: {children: React.ReactNode}) {
  const [id, setId] = useState<ThemeId>('default')

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then(saved => {
        if (saved && APP_THEMES.some(t => t.id === saved))
          setId(saved as ThemeId)
      })
      .catch(() => {})
  }, [])

  const value = useMemo(
    () => ({
      theme: APP_THEMES.find(t => t.id === id) ?? APP_THEMES[0],
      setTheme: (next: ThemeId) => {
        setId(next)
        void AsyncStorage.setItem(STORAGE_KEY, next).catch(() => {})
      },
    }),
    [id],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useAppTheme() {
  return useContext(ThemeContext)
}
