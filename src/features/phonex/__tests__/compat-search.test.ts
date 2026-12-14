import {type CompatResult} from '../api'
import {searchCompatPool} from '../compat-search'

const pool: CompatResult[] = [
  {
    id: '1',
    brand: 'SAMSUNG',
    type: 'SCREEN',
    sub: 'Galaxy A',
    models: ['A10', 'A10s', 'A20'],
  },
  {
    id: '2',
    brand: 'SAMSUNG',
    type: 'SCREEN',
    sub: 'Galaxy J',
    models: ['J5', 'J7'],
  },
  {
    id: '3',
    brand: 'APPLE',
    type: 'SCREEN',
    sub: 'iPhone',
    models: ['iPhone 11'],
  },
]

describe('searchCompatPool', () => {
  it('shows nothing before the user types', () => {
    expect(searchCompatPool(pool, '')).toEqual([])
    expect(searchCompatPool(pool, '   ')).toEqual([])
  })

  it('matches from the first character', () => {
    expect(searchCompatPool(pool, 'a').map(r => r.id)).toContain('1')
    expect(searchCompatPool(pool, 'J7').map(r => r.id)).toEqual(['2'])
  })

  it('ranks exact model matches first', () => {
    const rows: CompatResult[] = [
      {id: 'x', brand: 'SAMSUNG', type: 'SCREEN', models: ['A10s']},
      {id: 'y', brand: 'SAMSUNG', type: 'SCREEN', models: ['A10']},
    ]
    expect(searchCompatPool(rows, 'A10').map(r => r.id)).toEqual(['y', 'x'])
  })

  it('matches the sub type and brand too', () => {
    expect(searchCompatPool(pool, 'iPhone').map(r => r.id)).toEqual(['3'])
    expect(searchCompatPool(pool, 'Galaxy J').map(r => r.id)).toEqual(['2'])
  })
})
