import {useWindowDimensions} from 'react-native'

/** أقصى عرض للمحتوى على الشاشات الكبيرة، كي لا تتمدّد الصفوف بلا حد. */
export const PX_MAX_CONTENT = 1480
const GRID_PADDING = 28
const GRID_GAP = 12

/**
 * مقاسات شاشات فون إكس حسب عرض النافذة: عمود واحد على الهاتف، وشبكة
 * أوسع على الحاسوب. تُحسب البطاقات من عرض المحتوى لا من عرض النافذة،
 * فلا تخرج الشبكة عن الحاوية عند توسيطها.
 */
export function usePxLayout() {
  const {width, height} = useWindowDimensions()
  const contentW = Math.min(width, PX_MAX_CONTENT)
  const desktop = width >= 900
  const brandCols =
    width >= 1600 ? 6 : width >= 1250 ? 5 : desktop ? 4 : 3
  const resultCols = width >= 1400 ? 3 : desktop ? 2 : 1
  const cardW =
    (contentW - GRID_PADDING - (brandCols - 1) * GRID_GAP) / brandCols
  return {width, height, contentW, desktop, brandCols, resultCols, cardW}
}
