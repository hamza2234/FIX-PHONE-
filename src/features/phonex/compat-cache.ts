import {type CompatResult} from './api'

/*
 * صفوف التوافقات تُنزَّل مرة واحدة لكل (حساب، شركة، نوع) وتُخزَّن على الجهاز،
 * فيصير البحث محليًا وفوريًا. تنتهي صلاحية النسخة أسبوعًا، وتُمسح فورًا عند
 * انتهاء الاشتراك حتى لا يبقى محتوى مدفوع على جهاز غير مشترك.
 */
const PREFIX = 'phonex_compat_v1_'
const TTL_MS = 7 * 24 * 60 * 60 * 1000

type Entry = {at: number; rows: CompatResult[]}

const mem = new Map<string, Entry>()

function keyOf(did: string, brand: string, type: string) {
  return `${PREFIX}${did}:${brand}:${type}`
}

function fresh(entry: Entry | null | undefined): CompatResult[] | null {
  if (!entry || !Array.isArray(entry.rows)) return null
  if (Date.now() - entry.at > TTL_MS) return null
  return entry.rows
}

async function storage() {
  return (await import('@react-native-async-storage/async-storage')).default
}

/** النسخة الساخنة في الذاكرة — تُعرض في نفس اللحظة بلا انتظار. */
export function peekCompatCache(
  did: string,
  brand: string,
  type: string,
): CompatResult[] | null {
  return fresh(mem.get(keyOf(did, brand, type)))
}

export async function loadCompatCache(
  did: string,
  brand: string,
  type: string,
): Promise<CompatResult[] | null> {
  const key = keyOf(did, brand, type)
  const hot = fresh(mem.get(key))
  if (hot) return hot
  try {
    const AS = await storage()
    const raw = await AS.getItem(key)
    if (!raw) return null
    const entry = JSON.parse(raw) as Entry
    const rows = fresh(entry)
    if (rows) {
      mem.set(key, entry)
      return rows
    }
    await AS.removeItem(key)
  } catch {}
  return null
}

export async function saveCompatCache(
  did: string,
  brand: string,
  type: string,
  rows: CompatResult[],
): Promise<void> {
  const key = keyOf(did, brand, type)
  const entry: Entry = {at: Date.now(), rows}
  mem.set(key, entry)
  try {
    const AS = await storage()
    await AS.setItem(key, JSON.stringify(entry))
  } catch {}
}

/** يُستدعى عند انتهاء الاشتراك أو تسجيل الخروج. */
export async function clearCompatCache(): Promise<void> {
  mem.clear()
  try {
    const AS = await storage()
    const keys = await AS.getAllKeys()
    const mine = keys.filter(k => k.startsWith(PREFIX))
    if (mine.length) await AS.multiRemove(mine)
  } catch {}
}
