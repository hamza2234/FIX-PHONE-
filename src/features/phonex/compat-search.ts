import {type CompatResult} from './api'
import {normAr} from './search'

/**
 * فواصل الكلمات في أسماء الموديلات: مسافة وشرطات وأقواس ونقاط.
 * «smart 5a» كلمتان، و«a50c» كلمة واحدة — وهذا فرق حاسم في البحث.
 */
const WORD_SEP = /[\s\-_/\\.,+()[\]]+/

function words(s: string): string[] {
  return normAr(s).split(WORD_SEP).filter(Boolean)
}

/** اسم الشركة يأتي بصيغة «01xiaomi» — الأرقام بادئة ترتيب لا اسم. */
function brandName(brand: string): string {
  return normAr(brand).replace(/^[0-9]+/, '')
}

/**
 * جودة مطابقة كلمة البحث بكلمة في النصّ:
 * 3 = الكلمة نفسها، 2 = تبدأ بها، 1 = تحتويها (ثلاثة أحرف فأكثر)، 0 = لا.
 *
 * الرقم لا يُطابق إلا ككلمة كاملة أو كبداية كلمة لا يليها رقم: «5» تُطابق
 * «5» و«5a» و«5+»، ولا تُطابق «50» ولا «a50c» ولا «s15». بدون هذا الشرط
 * كان حرف واحد يُغرق الشاشة بكل صفّ فيه رقم.
 */
function wordQuality(word: string, token: string): number {
  if (word === token) return 3
  if (word.startsWith(token)) {
    const numeric = /^[0-9]+$/.test(token)
    if (numeric && /[0-9]/.test(word.charAt(token.length))) return 0
    return 2
  }
  if (token.length >= 3 && word.includes(token)) return 1
  return 0
}

/**
 * درجة تطابق نصّ واحد مع الاستعلام — الأصغر أقرب:
 * 0 = النصّ نفسه، 1 = عبارة تامة من أوله، 2 = عبارة تامة في وسطه،
 * 3 = عبارة تامة بعد كلمات سابقة، 4 = كل الكلمات بالترتيب مع فجوات،
 * 5 = كل الكلمات بأي ترتيب، 6 = تطابق تسلسلي (حروف متفرقة)، 99 = لا يطابق.
 *
 * العبارة تُطابق بكلمات متجاورة فقط، فـ«smart 5» لا تجلب «infinix note 5»
 * — وهذا أصل الإغراق الذي كان يُظهر كل أجهزة سمارت.
 */
export function compatScore(text: string, query: string): number {
  const tw = words(text)
  const qw = words(query)
  if (!qw.length || !tw.length) return 99
  if (tw.join(' ') === qw.join(' ')) return 0

  let best = 99
  for (let i = 0; i + qw.length <= tw.length; i++) {
    let sum = 0
    let ok = true
    for (let k = 0; k < qw.length; k++) {
      const q = wordQuality(tw[i + k], qw[k])
      if (!q) {
        ok = false
        break
      }
      sum += q
    }
    if (!ok) continue
    const exact = qw.every((t, k) => tw[i + k] === t)
    const base = i === 0 ? (exact ? 1 : 2) : 3
    // مجموع الجودة يفصل «smart 5» (تام) عن «smart 5a» (بادئة) داخل الرتبة.
    best = Math.min(best, base - sum / 1000)
  }
  if (best < 99) return best

  // كل الكلمات موجودة ولو متفرقة: بالترتيب أولًا ثم بأي ترتيب.
  let at = 0
  for (const w of tw) {
    if (at < qw.length && wordQuality(w, qw[at])) at++
  }
  if (at === qw.length) return 4
  if (qw.every(t => tw.some(w => wordQuality(w, t)))) return 5

  // التسلسل المتفرق للمفتاح الواحد فقط وبأربعة أحرف فأكثر: «iphon» → iphone.
  const single = qw.length === 1 ? qw[0] : ''
  if (single.length >= 4) {
    const squashed = tw.join('')
    let j = 0
    for (const ch of squashed) {
      if (ch === single[j]) j++
      if (j === single.length) break
    }
    if (j === single.length) return 6
  }
  return 99
}

/**
 * درجة الصفّ: أفضل موديل يفوز، ويُقارن الموديل وحده ومع اسم الشركة قبله
 * («infinix smart 5» يُطابق استعلام «infinix smart 5» رغم أن الموديل مخزّن
 * «smart 5» وحده). مطابقة النوع الفرعي أو اسم الشركة وحدهما تُرتَّب أخيرًا
 * كي لا تسبق نتيجةً حقيقية.
 */
export function compatRowScore(row: CompatResult, query: string): number {
  const brand = brandName(row.brand)
  let model = 99
  for (const m of row.models) {
    const s = compatScore(m, query)
    if (s < model) model = s
    if (brand) {
      const sb = compatScore(`${brand} ${m}`, query)
      // أفضلية ضئيلة للموديل وحده: «infinix smart 5» المخزّن نصًّا يسبق
      // صفًّا طابقناه بضمّ اسم الشركة إلى موديل آخر.
      if (sb < 99 && sb + 0.001 < model) model = sb + 0.001
    }
    if (model === 0) break
  }
  let meta = 99
  if (row.sub) meta = Math.min(meta, compatScore(row.sub, query) + 0.5)
  if (brand) meta = Math.min(meta, compatScore(brand, query) + 1.5)
  return Math.min(model, meta)
}

/** أقصى رتبة تُعدّ «مطابقة عبارة» — ما بعدها مطابقة فضفاضة تُعرض عند العجز فقط. */
const STRICT_MAX = 3

/** أقل عدد أحرف يُبحث به: حرف واحد يطابق كل شيء تقريبًا. */
export const MIN_QUERY = 2

export interface CompatSearchOptions {
  /** إخفاء الصفوف المتطابقة المحتوى (نفس الشركة والنوع والموديلات). */
  dedupe?: boolean
  /** أقصى عدد صفوف تُعاد. */
  limit?: number
}

function rowSignature(row: CompatResult): string {
  return [
    row.brand,
    row.type,
    row.sub || '',
    [...row.models].sort().join('\u0001'),
  ].join('\u0002')
}

/**
 * البحث المحلي على الصفوف المحمَّلة. لا نتائج قبل حرفين.
 *
 * قاعدة الحسم: إن وُجد مطابق عبارة واحد فلا تُعرض المطابقات الفضفاضة،
 * فالبحث عن «smart 5» يعطي صفوف smart 5 وsmart 5a فقط، لا كل ما فيه «5».
 */
export function searchCompatPool(
  rows: CompatResult[],
  query: string,
  opts: CompatSearchOptions = {},
): CompatResult[] {
  const q = query.trim()
  if (q.length < MIN_QUERY) return []
  const scored: Array<{s: number; i: number; row: CompatResult}> = []
  rows.forEach((row, i) => {
    const s = compatRowScore(row, q)
    if (s < 99) scored.push({s, i, row})
  })
  scored.sort((a, b) => a.s - b.s || a.i - b.i)
  const strict = scored.filter(x => x.s <= STRICT_MAX)
  let out = (strict.length ? strict : scored).map(x => x.row)

  if (opts.dedupe !== false) {
    const seen = new Set<string>()
    out = out.filter(row => {
      const key = rowSignature(row)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }
  return opts.limit ? out.slice(0, opts.limit) : out
}

/**
 * الموديلات التي طابقت الاستعلام داخل صفّ — تُعرض وحدها في البطاقة كي
 * يرى المستخدم سبب الظهور لا كل موديلات القطعة.
 */
export function matchingModels(
  row: CompatResult,
  query: string,
): {shown: string[]; hidden: number} {
  const q = query.trim()
  if (!q) return {shown: row.models, hidden: 0}
  const brand = brandName(row.brand)
  const scored = row.models
    .map(m => ({
      m,
      s: Math.min(
        compatScore(m, q),
        brand ? compatScore(`${brand} ${m}`, q) : 99,
      ),
    }))
    .filter(x => x.s < 99)
  if (!scored.length) return {shown: row.models, hidden: 0}
  scored.sort((a, b) => a.s - b.s)
  return {
    shown: scored.map(x => x.m),
    hidden: row.models.length - scored.length,
  }
}
