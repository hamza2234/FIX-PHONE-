import {type CompatResult} from '../api'
import {compatScore, matchingModels, searchCompatPool} from '../compat-search'

function row(
  id: string,
  brand: string,
  models: string[],
  sub = '',
  type = 'SCREEN',
): CompatResult {
  return {id, brand, type, sub, models}
}

/* مأخوذة من صفوف حقيقية: الصفّ الواحد يجمع موديلات كثيرة، والبحث يجب أن
 * يُظهر المطابق منها فقط لا الصفّ كله. */
const pool: CompatResult[] = [
  row('1', '05infinix', [
    'smart 5',
    'smart 5a',
    'smart 6',
    'smart 10',
    'infinix note 5',
  ]),
  row('2', '05infinix', ['infinix smart 5'], '', 'GLASS'),
  row('3', '04samsung', ['a10', 'a10s', 'a50c', 's15'], 'Galaxy A'),
  row('4', '01xiaomi', ['redmi note 10', 'redmi note 10 pro', 'poco m2']),
]

const ids = (rows: CompatResult[]) => rows.map(r => r.id)

describe('searchCompatPool', () => {
  it('shows nothing before two characters', () => {
    expect(searchCompatPool(pool, '')).toEqual([])
    expect(searchCompatPool(pool, '   ')).toEqual([])
    expect(searchCompatPool(pool, 's')).toEqual([])
  })

  it('matches from the first two characters', () => {
    expect(ids(searchCompatPool(pool, 'J7'))).toEqual([])
    expect(ids(searchCompatPool(pool, 'a1'))).toEqual(['3'])
  })

  it('ranks exact model matches first', () => {
    const rows: CompatResult[] = [
      row('x', 'SAMSUNG', ['A10s']),
      row('y', 'SAMSUNG', ['A10']),
    ]
    expect(ids(searchCompatPool(rows, 'A10'))).toEqual(['y', 'x'])
  })

  it('matches the sub type and brand too', () => {
    expect(ids(searchCompatPool(pool, 'Galaxy A'))).toEqual(['3'])
    expect(ids(searchCompatPool(pool, 'samsung'))).toEqual(['3'])
  })

  it('keeps «smart 5» to smart 5 only, not every smart model', () => {
    const out = searchCompatPool(pool, 'smart 5')
    expect(ids(out)).toEqual(['1', '2'])
    expect(out[0].models).toContain('smart 10')
    // الموديلات غير المطابقة لا تُعرض في البطاقة
    expect(matchingModels(out[0], 'smart 5')).toEqual({
      shown: ['smart 5', 'smart 5a'],
      hidden: 3,
    })
  })

  it('does not let a number match inside another number', () => {
    // «5» لا تُطابق «a50c» ولا «s15»، و«10» لا تُطابق «a10»
    expect(compatScore('a50c', '5')).toBe(99)
    expect(compatScore('s15', '5')).toBe(99)
    expect(compatScore('a10', '10')).toBe(99)
    expect(compatScore('smart 5a', '5')).toBeLessThan(99)
    // «a5» بادئة شرعية لـ«a50c» — البحث بالبادئة مقصود
    expect(ids(searchCompatPool(pool, 'a5'))).toEqual(['3'])
    expect(ids(searchCompatPool(pool, 'a50'))).toEqual(['3'])
    expect(ids(searchCompatPool(pool, 'a51'))).toEqual([])
  })

  it('matches brand and model together', () => {
    expect(ids(searchCompatPool(pool, 'infinix smart 5'))).toEqual(['2', '1'])
  })

  it('falls back to loose matching only when nothing is exact', () => {
    // لا مطابق عبارة لـ«note 5»… بل يوجد: «infinix note 5» عبارة تامة
    expect(ids(searchCompatPool(pool, 'note 5'))).toEqual(['1'])
    // «m2 poco» مقلوبة: تُطابق فضفاضًا فقط، فتُعرض لأن لا مطابق عبارة
    expect(ids(searchCompatPool(pool, 'm2 poco'))).toEqual(['4'])
  })

  it('matches Arabic model names with hamza and taa variants', () => {
    const rows: CompatResult[] = [
      row('ar', 'apple', ['ايفون 11', 'ايفون 11 برو', 'ايفون 12']),
    ]
    expect(ids(searchCompatPool(rows, 'آيفون 11'))).toEqual(['ar'])
    expect(matchingModels(rows[0], 'ايفون 11').shown).toEqual([
      'ايفون 11',
      'ايفون 11 برو',
    ])
  })

  it('hides duplicate rows and caps the list', () => {
    const dup = [row('a', 'itel', ['smart 5']), row('b', 'itel', ['smart 5'])]
    expect(ids(searchCompatPool(dup, 'smart 5'))).toEqual(['a'])
    expect(ids(searchCompatPool(dup, 'smart 5', {dedupe: false}))).toEqual([
      'a',
      'b',
    ])
    expect(searchCompatPool(pool, 'smart', {limit: 1})).toHaveLength(1)
  })
})
