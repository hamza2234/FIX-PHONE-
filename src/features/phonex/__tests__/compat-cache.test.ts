import AsyncStorage from '@react-native-async-storage/async-storage'

import {type CompatResult} from '../api'
import {
  clearCompatCache,
  loadCompatCache,
  peekCompatCache,
  saveCompatCache,
} from '../compat-cache'

const rows: CompatResult[] = [
  {id: '1', brand: 'SAMSUNG', type: 'SCREEN', sub: 'A10', models: ['A10']},
]

describe('compat-cache', () => {
  beforeEach(async () => {
    await clearCompatCache()
  })

  it('returns saved rows immediately', async () => {
    await saveCompatCache('did:1', 'SAMSUNG', 'SCREEN', rows)
    expect(peekCompatCache('did:1', 'SAMSUNG', 'SCREEN')).toEqual(rows)
    await expect(
      loadCompatCache('did:1', 'SAMSUNG', 'SCREEN'),
    ).resolves.toEqual(rows)
  })

  it('hydrates from storage written by a previous session', async () => {
    await AsyncStorage.setItem(
      'phonex_compat_v1_did:2:APPLE:BATTERY',
      JSON.stringify({at: Date.now(), rows}),
    )
    await expect(loadCompatCache('did:2', 'APPLE', 'BATTERY')).resolves.toEqual(
      rows,
    )
  })

  it('drops expired entries', async () => {
    await AsyncStorage.setItem(
      'phonex_compat_v1_did:3:APPLE:GLASS',
      JSON.stringify({at: Date.now() - 8 * 24 * 60 * 60 * 1000, rows}),
    )
    await expect(loadCompatCache('did:3', 'APPLE', 'GLASS')).resolves.toBeNull()
    await expect(
      AsyncStorage.getItem('phonex_compat_v1_did:3:APPLE:GLASS'),
    ).resolves.toBeNull()
  })

  it('clears every cached brand when the subscription ends', async () => {
    await saveCompatCache('did:4', 'SAMSUNG', 'SCREEN', rows)
    await saveCompatCache('did:4', 'APPLE', 'BATTERY', rows)
    await clearCompatCache()
    expect(peekCompatCache('did:4', 'SAMSUNG', 'SCREEN')).toBeNull()
    const keys = await AsyncStorage.getAllKeys()
    expect(keys.filter(k => k.startsWith('phonex_compat_v1_'))).toEqual([])
  })
})
