import {type CompatResult} from './api'
import {smartScore} from './search'

/**
 * بحث محلي على الصفوف المحمَّلة مسبقًا. لا نتائج قبل حرف واحد، والترتيب
 * بالأقرب تطابقًا أولًا.
 */
export function searchCompatPool(
  rows: CompatResult[],
  query: string,
): CompatResult[] {
  const q = query.trim()
  if (!q) return []
  const scored: Array<[number, CompatResult]> = []
  for (const row of rows) {
    let best = 99
    for (const model of row.models) {
      const score = smartScore(model, q)
      if (score < best) best = score
      if (best === 0) break
    }
    if (row.sub) best = Math.min(best, smartScore(row.sub, q))
    best = Math.min(best, smartScore(row.brand, q))
    if (best < 99) scored.push([best, row])
  }
  scored.sort((a, b) => a[0] - b[0])
  return scored.map(x => x[1])
}
