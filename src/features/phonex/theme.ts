import {ACCENT_COLORS, getAccentColor} from '#/alf/accent'

// ألوان هوية «فون إكس» — مطابقة لتطبيق فون إكس (Flutter).
// تُستخدم فقط في شاشات Story الخاصة (التوافقات/المخططات) دون لمس نواة Story.
export const PX = {
  // الهوية البرتقالية مطابقة لتطبيق فون إكس الأصلي (XTheme.accent).
  accent: '#FF7A18',
  accent2: '#FFB020',
  cyan: '#22D3EE',
  gold: '#F5B942',
  danger: '#FF5470',
  ok: '#2EE6A8',
  dark: {
    bg: '#0B0E17',
    surface: '#131826',
    surface2: '#1B2236',
    text: '#EAEEF7',
    dim: '#8A93A8',
  },
  light: {
    bg: '#EDF0F7',
    surface: '#FFFFFF',
    surface2: '#E4E8F2',
    text: '#10141F',
    dim: '#4E576C',
  },
  r: {sm: 12, md: 16, lg: 20, xl: 26},
} as const

const LUX_PALETTE = {
  bg: '#0B0713',
  surface: '#171026',
  surface2: '#251A3C',
  text: '#F5EDD8',
  dim: '#A797C4',
} as const

export function palette(scheme: string | null | undefined) {
  if (scheme === 'lux') return LUX_PALETTE
  return scheme === 'light' ? PX.light : PX.dark
}

/** لون التطبيق المختار في الضبط (أو الافتراضي) — تُتبعه أزرار فون إكس. */
export function accentColor(): string {
  return ACCENT_COLORS[getAccentColor()] || PX.accent
}
