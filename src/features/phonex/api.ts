import {APP_VERSION} from '#/env'

// عميل خادم Story المستقل على Cloudflare. لا علاقة له بخادم فون إكس.
export const BASE = 'https://story-api.hmzzhproxy29127.workers.dev'

export class ApiError extends Error {
  status: number
  daysLeft?: number
  constructor(message: string, status: number, daysLeft?: number) {
    super(message)
    this.status = status
    this.daysLeft = daysLeft
  }
}

export interface Subscription {
  plan: string | null
  expires_at: number
  active: boolean
  days_left?: number
  reason?: string
}

export interface SessionInfo {
  ok: boolean
  did: string
  handle: string
  is_owner?: boolean
  subscription: Subscription
  /** النسخة موقوفة من لوحة المالك: يجب التحديث قبل الاستخدام. */
  blocked?: boolean
  update_url?: string
}

export interface Brand {
  id: string
  label: string
  file: string
  records: number
  key?: string
  name?: string
  members?: string[]
}

export interface SchemBrand {
  key: string
  n: number
}

export interface CompatResult {
  id: string
  brand: string
  type: string
  sub?: string
  models: string[]
}

export interface SchematicFile {
  id: string
  size?: number
}

export interface OwnerStats {
  installs: number
  users: number
  subscribers: number
  expired: number
  trial: number
  today_installs: number
  today_users: number
  compat_today: number
  schem_today: number
}

const INSTALL_KEY = 'story_install_id'
let cachedInstallId = ''
let installPromise: Promise<string> | null = null

export function setInstallId(id: string) {
  if (id) cachedInstallId = id
}

/**
 * معرّف ثابت للجهاز يبقى نفسه بعد إعادة التثبيت، وإلا عاد المستخدم إلى
 * «الحساب مربوط بهاتف آخر» عند كل حذف وتنزيل. معرّف التخزين المحلي احتياطي
 * على المنصّات التي لا توفّر معرّف جهاز (iOS/الويب).
 */
/**
 * معرّف ثابت للجهاز. أندرويد يعطي Android ID، وiOS يعطي IDFV — كلاهما يبقى
 * بعد إعادة التثبيت، فلا يقفل الخادمُ المستخدمَ خارج حسابه بلا داعٍ.
 */
async function stableDeviceId(): Promise<string> {
  try {
    const app = await import('expo-application')
    const androidId = app.getAndroidId?.()
    if (androidId) return `and-${androidId}`
    const idfv = await app.getIosIdForVendorAsync?.()
    if (idfv) return `ios-${idfv}`
  } catch {}
  return ''
}

/** معرّف التثبيت يُرسل مع كل طلب حتى يربط الخادم الاشتراك بهاتف واحد. */
export async function loadInstallId(): Promise<string> {
  if (cachedInstallId) return cachedInstallId
  if (!installPromise) {
    installPromise = (async () => {
      const AsyncStorage = (
        await import('@react-native-async-storage/async-storage')
      ).default
      const stored = await AsyncStorage.getItem(INSTALL_KEY)
      // المخزَّن أولًا: تغيير طريقة توليد المعرّف لا يجوز أن يقفل المستخدم
      // الحالي خارج حسابه بحجة «هاتف آخر».
      const id =
        stored ||
        (await stableDeviceId()) ||
        `${Date.now()}-${Math.random().toString(36).slice(2)}`
      if (id !== stored) await AsyncStorage.setItem(INSTALL_KEY, id)
      cachedInstallId = id
      return id
    })().catch(() => '')
  }
  return installPromise
}

export interface OwnerLookup {
  exists: boolean
  did: string
  handle: string
  plan: string | null
  expires_at: number
  days_left: number
  device_bound?: boolean
  device_at?: number
  device_hint?: string
}

function authHeaders(did: string, accessJwt: string): Record<string, string> {
  return {authorization: `Bearer ${accessJwt}`, 'x-did': did}
}

function ownerHeaders(
  did: string,
  accessJwt: string,
  ownerKey?: string,
): Record<string, string> {
  const h = authHeaders(did, accessJwt)
  if (ownerKey) h['x-owner-key'] = ownerKey
  return h
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const iid = await loadInstallId()
  const headers: Record<string, string> = {
    ...((init?.headers as Record<string, string> | undefined) || {}),
  }
  if (iid) headers['x-install-id'] = iid
  if (APP_VERSION) headers['x-app-version'] = APP_VERSION
  const res = await fetch(BASE + path, {...init, headers})
  const data = (await res.json().catch(() => ({}))) as {
    error?: string
    days_left?: number
  }
  if (!res.ok)
    throw new ApiError(
      data.error || `HTTP ${res.status}`,
      res.status,
      data.days_left,
    )
  return data as T
}

export function verifySession(
  did: string,
  accessJwt: string,
): Promise<SessionInfo> {
  return req<SessionInfo>('/v1/xapp/session', {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify({did, accessJwt}),
  })
}

export async function getSubscription(
  did: string,
  accessJwt: string,
): Promise<Subscription> {
  const d = await req<{subscription: Subscription}>('/v1/xapp/subscription', {
    headers: authHeaders(did, accessJwt),
  })
  return d.subscription
}

export async function registerInstall(
  installId: string,
  platform: string,
  did?: string,
): Promise<void> {
  try {
    await req('/v1/install', {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({installId, platform, did}),
    })
  } catch {
    // عدّاد الإحصائيات لا يجب أن يعطّل التطبيق.
  }
}

let memBrands: Brand[] | null = null
let memSchemBrands: SchemBrand[] | null = null

async function readStore<T>(key: string): Promise<T | null> {
  try {
    const AS = (await import('@react-native-async-storage/async-storage'))
      .default
    const raw = await AS.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

async function writeStore(key: string, value: unknown) {
  try {
    const AS = (await import('@react-native-async-storage/async-storage'))
      .default
    await AS.setItem(key, JSON.stringify(value))
  } catch {}
}

/** القائمة المحفوظة محليًا — تُعرض فورًا بلا انتظار الشبكة. */

// قائمة أولية حتى تظهر الشركات فورًا قبل وصول رد الشبكة.
const SEED_BRAND_KEYS = [
  'APPLE',
  'SAMSUNG',
  'XIAOMI',
  'HUAWEI',
  'OPPO',
  'VIVO',
  'REALME',
  'INFINIX',
  'TECNO',
  'NOKIA',
  'ONEPLUS',
  'LENOVO',
  'ITEL',
  'HONOR',
  'CLEAN',
] as const

const SEED_BRANDS: Brand[] = SEED_BRAND_KEYS.map(k => ({
  id: k,
  label: k === 'ONEPLUS' ? 'OnePlus' : k[0] + k.slice(1).toLowerCase(),
  file: k,
  records: 0,
}))

const SEED_SCHEM_BRANDS: SchemBrand[] = SEED_BRAND_KEYS.map(k => ({
  key: k,
  n: 0,
}))

export function peekBrands(): Brand[] {
  return memBrands || SEED_BRANDS
}

export function peekSchemBrands(): SchemBrand[] {
  return memSchemBrands || SEED_SCHEM_BRANDS
}

export async function hydrateBrands(): Promise<Brand[]> {
  if (memBrands) return memBrands
  const stored = await readStore<Brand[]>('phonex_brands_cache')
  if (stored?.length) memBrands = stored
  return memBrands || []
}

export async function hydrateSchemBrands(): Promise<SchemBrand[]> {
  if (memSchemBrands) return memSchemBrands
  const stored = await readStore<SchemBrand[]>('phonex_schem_brands_cache')
  if (stored?.length) memSchemBrands = stored
  return memSchemBrands || []
}

export async function listBrands(
  did: string,
  accessJwt: string,
): Promise<Brand[]> {
  const d = await req<{brands: Brand[]}>('/v1/brands', {
    headers: authHeaders(did, accessJwt),
  })
  memBrands = d.brands || []
  void writeStore('phonex_brands_cache', memBrands)
  return memBrands
}

export async function listSchematics(
  did: string,
  accessJwt: string,
  q = '',
  brand = '',
  offset = 0,
): Promise<{total: number; files: SchematicFile[]}> {
  const params = new URLSearchParams()
  if (q) params.set('q', q)
  if (brand) params.set('brand', brand)
  params.set('limit', '1000')
  if (offset > 0) params.set('offset', String(offset))
  const d = await req<{
    total: number
    files: Array<{id?: string; key?: string; size?: number}>
  }>(`/v1/schematics?${params.toString()}`, {
    headers: authHeaders(did, accessJwt),
  })
  const files = (d.files || [])
    .map(f => ({id: String(f.id ?? f.key ?? ''), size: f.size}))
    .filter(f => f.id.length > 0)
  return {total: d.total || 0, files}
}

export async function listAllSchematics(
  did: string,
  accessJwt: string,
  brand: string,
  q = '',
): Promise<{total: number; files: SchematicFile[]}> {
  const files: SchematicFile[] = []
  let total = 0
  for (let page = 0; page < 20; page++) {
    const r = await listSchematics(did, accessJwt, q, brand, files.length)
    total = r.total
    files.push(...r.files)
    if (r.files.length === 0 || files.length >= total) break
  }
  return {total, files}
}

export async function listSchemBrands(
  did: string,
  accessJwt: string,
): Promise<SchemBrand[]> {
  const d = await req<{brands: SchemBrand[]}>('/v1/schem-brands', {
    headers: authHeaders(did, accessJwt),
  })
  memSchemBrands = d.brands || []
  void writeStore('phonex_schem_brands_cache', memSchemBrands)
  return memSchemBrands
}

export async function searchCompat(
  did: string,
  accessJwt: string,
  q: string,
  brand = '',
  type = '',
): Promise<{total: number; results: CompatResult[]}> {
  const params = new URLSearchParams()
  if (q) params.set('q', q)
  if (brand) params.set('brand', brand)
  if (type) params.set('type', type)
  const d = await req<{total: number; results: CompatResult[]}>(
    `/v1/compat?${params.toString()}`,
    {headers: authHeaders(did, accessJwt)},
  )
  return {total: d.total || 0, results: d.results || []}
}

/** حجم الدفعة في التنزيل المسبق: صفوف الشركة/النوع كلها في طلب أو طلبين. */
const COMPAT_PAGE = 2000
const COMPAT_PAGES_MAX = 5
const COMPAT_TIMEOUT_MS = 15_000

/**
 * ينزّل كل صفوف شركة ونوع إلى الجهاز كي يكون البحث محليًا وفوريًا. الخادم
 * يحسب الدفعات بحثًا واحدًا في الساعة، فلا تستهلك حصة اليوم.
 */
export interface CompatPrefetch {
  total: number
  results: CompatResult[]
  /** الخادم يدعم التنزيل المسبق؛ وإلا يبقى البحث المباشر هو المسار. */
  bulk: boolean
}

export async function prefetchCompat(
  did: string,
  accessJwt: string,
  brand: string,
  type: string,
): Promise<CompatPrefetch> {
  const all: CompatResult[] = []
  const seen = new Set<string>()
  let total = 0
  for (let page = 0; page < COMPAT_PAGES_MAX; page++) {
    const params = new URLSearchParams({
      brand,
      type,
      bulk: '1',
      limit: String(COMPAT_PAGE),
      offset: String(all.length),
    })
    const d = await withDeadline(
      req<{
        total: number
        results: CompatResult[]
        limit?: number
      }>(`/v1/compat?${params.toString()}`, {
        headers: authHeaders(did, accessJwt),
      }),
      COMPAT_TIMEOUT_MS,
    )
    total = d.total || 0
    // خادم قديم يتجاهل limit/offset: لا نكرّر أول 100 صف، نرجع للبحث المباشر.
    if (typeof d.limit !== 'number') return {total, results: [], bulk: false}
    let added = 0
    for (const row of d.results || []) {
      if (seen.has(row.id)) continue
      seen.add(row.id)
      all.push(row)
      added++
    }
    if (added === 0 || all.length >= total) break
  }
  return {total, results: all, bulk: true}
}

function withDeadline<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new ApiError('انتهت مهلة التحميل', 0)),
      ms,
    )
    promise.then(
      v => {
        clearTimeout(timer)
        resolve(v)
      },
      e => {
        clearTimeout(timer)
        reject(e instanceof Error ? e : new ApiError(String(e), 0))
      },
    )
  })
}

export async function getFileToken(
  did: string,
  accessJwt: string,
  key: string,
): Promise<{url: string; ext: string; expires_in: number}> {
  const d = await req<{url: string; ext?: string; expires_in: number}>(
    '/v1/file-token',
    {
      method: 'POST',
      headers: {
        ...authHeaders(did, accessJwt),
        'content-type': 'application/json',
      },
      body: JSON.stringify({key}),
    },
  )
  return {url: BASE + d.url, ext: String(d.ext || ''), expires_in: d.expires_in}
}

export async function getOwnerStats(
  did: string,
  accessJwt: string,
  ownerKey?: string,
): Promise<OwnerStats> {
  const d = await req<{stats: OwnerStats}>('/v1/owner/stats', {
    headers: ownerHeaders(did, accessJwt, ownerKey),
  })
  return d.stats
}

export async function ownerLookup(
  did: string,
  accessJwt: string,
  handle: string,
  ownerKey?: string,
): Promise<OwnerLookup> {
  return req<OwnerLookup>(
    `/v1/owner/lookup?handle=${encodeURIComponent(handle)}`,
    {
      headers: ownerHeaders(did, accessJwt, ownerKey),
    },
  )
}

export async function grantHandle(
  did: string,
  accessJwt: string,
  handle: string,
  days: number,
  ownerKey?: string,
): Promise<{did: string; handle: string; days_left: number}> {
  return req('/v1/owner/grant-handle', {
    method: 'POST',
    headers: {
      ...ownerHeaders(did, accessJwt, ownerKey),
      'content-type': 'application/json',
    },
    body: JSON.stringify({handle, days}),
  })
}

export async function revokeHandle(
  did: string,
  accessJwt: string,
  handle: string,
  ownerKey?: string,
): Promise<void> {
  await req('/v1/owner/revoke-handle', {
    method: 'POST',
    headers: {
      ...ownerHeaders(did, accessJwt, ownerKey),
      'content-type': 'application/json',
    },
    body: JSON.stringify({handle}),
  })
}

export interface GrantAllResult {
  ok: boolean
  days: number
  scope: GiftScope
  affected: number
  dry_run?: boolean
  at?: number
}

export type GiftScope = 'all' | 'active' | 'expired'

export async function grantAll(
  did: string,
  accessJwt: string,
  days: number,
  scope: GiftScope,
  opts: {dryRun?: boolean} = {},
  ownerKey?: string,
): Promise<GrantAllResult> {
  return req<GrantAllResult>('/v1/owner/grant-all', {
    method: 'POST',
    headers: {
      ...ownerHeaders(did, accessJwt, ownerKey),
      'content-type': 'application/json',
    },
    body: JSON.stringify({days, scope, dryRun: !!opts.dryRun}),
  })
}

export async function claimOwner(
  did: string,
  accessJwt: string,
  ownerKey: string,
): Promise<void> {
  await req('/v1/owner/claim', {
    method: 'POST',
    headers: {
      ...authHeaders(did, accessJwt),
      'x-owner-key': ownerKey,
      'content-type': 'application/json',
    },
    body: '{}',
  })
}

export interface OwnerEvent {
  id: number
  did: string
  kind: string
  payload: string
  created_at: number
  handle?: string | null
}

export interface OwnerUser {
  did: string
  handle: string
  plan: string | null
  expires_at: number
  created_at: number
  updated_at: number
  revoked?: number
  device_bound?: boolean
  device_at?: number
  device_hint?: string
}

export interface OwnerBan {
  kind: string
  target: string
  reason: string
  until: number
  created_at: number
}

export interface OwnerSettings {
  compatPerDay: number
  schemPerDay: number
  trialDays: number
  compatLocked: boolean
  schematicsLocked: boolean
  freeAccess: boolean
  ownerDids: string[]
  supportUrl: string
  blockedVersions: string[]
}

export async function ownerRecent(
  did: string,
  accessJwt: string,
  limit = 10,
  ownerKey?: string,
): Promise<{users: OwnerUser[]; events: OwnerEvent[]}> {
  return req(`/v1/owner/recent?limit=${limit}`, {
    headers: ownerHeaders(did, accessJwt, ownerKey),
  })
}

export async function ownerAttacks(
  did: string,
  accessJwt: string,
  limit = 20,
  ownerKey?: string,
): Promise<{events: OwnerEvent[]; bans: OwnerBan[]}> {
  return req(`/v1/owner/attacks?limit=${limit}`, {
    headers: ownerHeaders(did, accessJwt, ownerKey),
  })
}

export async function blockScreens(
  did: string,
  accessJwt: string,
  targetDid: string,
  blocked: boolean,
  ownerKey?: string,
): Promise<{screens_blocked: boolean}> {
  return req('/v1/owner/block-screens', {
    method: 'POST',
    headers: {
      ...ownerHeaders(did, accessJwt, ownerKey),
      'content-type': 'application/json',
    },
    body: JSON.stringify({did: targetDid, blocked}),
  })
}

export async function banUser(
  did: string,
  accessJwt: string,
  targetDid: string,
  opts: {hours?: number; permanent?: boolean; reason?: string} = {},
  ownerKey?: string,
): Promise<void> {
  await req('/v1/owner/ban', {
    method: 'POST',
    headers: {
      ...ownerHeaders(did, accessJwt, ownerKey),
      'content-type': 'application/json',
    },
    body: JSON.stringify({did: targetDid, ...opts}),
  })
}

export async function unbanUser(
  did: string,
  accessJwt: string,
  targetDid: string,
  ownerKey?: string,
): Promise<void> {
  await req('/v1/owner/unban', {
    method: 'POST',
    headers: {
      ...ownerHeaders(did, accessJwt, ownerKey),
      'content-type': 'application/json',
    },
    body: JSON.stringify({did: targetDid}),
  })
}

/**
 * فك ربط جهاز المستخدم من لوحة المالك. القيد يبقى كما هو لكل الناس، لكن
 * صاحب اللوحة يستطيع تحرير حساب واحد بعينه فيُربط من جديد على أول هاتف يفتحه.
 */
export async function resetDevice(
  did: string,
  accessJwt: string,
  targetDid: string,
  ownerKey?: string,
): Promise<void> {
  await req('/v1/owner/reset-device', {
    method: 'POST',
    headers: {
      ...ownerHeaders(did, accessJwt, ownerKey),
      'content-type': 'application/json',
    },
    body: JSON.stringify({did: targetDid}),
  })
}

export async function getOwnerSettings(
  did: string,
  accessJwt: string,
  ownerKey?: string,
): Promise<OwnerSettings> {
  const d = await req<{settings: OwnerSettings}>('/v1/owner/settings', {
    headers: ownerHeaders(did, accessJwt, ownerKey),
  })
  return d.settings
}

export async function saveOwnerSettings(
  did: string,
  accessJwt: string,
  patch: Partial<OwnerSettings>,
  ownerKey?: string,
): Promise<OwnerSettings> {
  const d = await req<{settings: OwnerSettings}>('/v1/owner/settings', {
    method: 'POST',
    headers: {
      ...ownerHeaders(did, accessJwt, ownerKey),
      'content-type': 'application/json',
    },
    body: JSON.stringify(patch),
  })
  return d.settings
}

export interface OwnerCompatRecord {
  id: string
  brand: string
  type: string
  sub?: string
  models: string[]
  edited?: boolean
  created?: boolean
}

export interface OwnerCompatFields {
  compatibleModels?: string[]
  componentType?: string
  subCategory?: {name: string}
  note?: string
}

export async function ownerCompatList(
  did: string,
  accessJwt: string,
  brand: string,
  opts: {q?: string; type?: string; ownerKey?: string} = {},
): Promise<{total: number; records: OwnerCompatRecord[]; types: string[]}> {
  const params = new URLSearchParams({brand})
  if (opts.q) params.set('q', opts.q)
  if (opts.type) params.set('type', opts.type)
  const d = await req<{
    total?: number
    records?: OwnerCompatRecord[]
    types?: string[]
  }>(`/v1/owner/compat/list?${params.toString()}`, {
    headers: ownerHeaders(did, accessJwt, opts.ownerKey),
  })
  return {
    total: d.total || 0,
    records: d.records || [],
    types: d.types || [],
  }
}

async function ownerCompatEdit(
  did: string,
  accessJwt: string,
  body: Record<string, unknown>,
  ownerKey?: string,
): Promise<Record<string, unknown>> {
  return req<Record<string, unknown>>('/v1/owner/compat/edit', {
    method: 'POST',
    headers: {
      ...ownerHeaders(did, accessJwt, ownerKey),
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  })
}

export async function ownerCompatAdd(
  did: string,
  accessJwt: string,
  brand: string,
  rows: Array<{
    compatibleModels: string[]
    componentType: string
    subCategory?: string
    note?: string
  }>,
  ownerKey?: string,
): Promise<{ids: string[]}> {
  const d = await ownerCompatEdit(
    did,
    accessJwt,
    {op: 'add', brand, rows},
    ownerKey,
  )
  return {ids: Array.isArray(d.ids) ? (d.ids as string[]) : []}
}

export async function ownerCompatPatch(
  did: string,
  accessJwt: string,
  brand: string,
  id: string,
  fields: OwnerCompatFields,
  ownerKey?: string,
): Promise<OwnerCompatRecord> {
  const d = await ownerCompatEdit(
    did,
    accessJwt,
    {op: 'patch', brand, id, fields},
    ownerKey,
  )
  const rec = d.record
  if (!rec || typeof rec !== 'object' || (rec as OwnerCompatRecord).id !== id) {
    throw new ApiError('الخادم لم يؤكد حفظ التعديل', 409)
  }
  return rec as OwnerCompatRecord
}

export async function ownerCompatDelete(
  did: string,
  accessJwt: string,
  brand: string,
  id: string,
  ownerKey?: string,
): Promise<void> {
  await ownerCompatEdit(did, accessJwt, {op: 'delete', brand, id}, ownerKey)
}

export async function ownerCompatRestore(
  did: string,
  accessJwt: string,
  brand: string,
  id: string,
  ownerKey?: string,
): Promise<void> {
  await ownerCompatEdit(did, accessJwt, {op: 'restore', brand, id}, ownerKey)
}

export async function ownerCompatAddType(
  did: string,
  accessJwt: string,
  brand: string,
  name: string,
  ownerKey?: string,
): Promise<string> {
  const d = await ownerCompatEdit(
    did,
    accessJwt,
    {op: 'addType', brand, name},
    ownerKey,
  )
  return typeof d.name === 'string' && d.name ? d.name : name
}

export async function getPublicSettings(): Promise<{
  supportUrl: string
  trialDays: number
}> {
  const d = await req<{supportUrl?: string; trialDays?: number}>(
    '/v1/public/settings',
  )
  return {
    supportUrl: (d.supportUrl || '').trim(),
    trialDays: Math.max(0, Math.floor(Number(d.trialDays) || 0)),
  }
}

export interface Announcement {
  id: string
  title: string
  subtitle: string
  linkUrl: string
  imageUrl: string
  active?: boolean
  order?: number
  createdAt?: string
}

/** الإعلانات العامة التي ينشرها المالك من لوحة التحكم. */
export async function getPublicAnnouncements(): Promise<Announcement[]> {
  const d = await req<{announcements?: Announcement[]}>(
    '/v1/public/announcements',
  )
  return (d.announcements || []).filter(a => a && a.title && a.active !== false)
}

export async function ownerAnnouncements(
  did: string,
  accessJwt: string,
  ownerKey?: string,
): Promise<Announcement[]> {
  const d = await req<{announcements?: Announcement[]}>(
    '/v1/owner/announcements',
    {headers: ownerHeaders(did, accessJwt, ownerKey)},
  )
  return d.announcements || []
}

export async function createAnnouncement(
  did: string,
  accessJwt: string,
  input: {
    title: string
    subtitle?: string
    linkUrl?: string
    imageUrl?: string
    imageB64?: string
    imageExt?: string
  },
  ownerKey?: string,
): Promise<Announcement> {
  const d = await req<{announcement: Announcement}>('/v1/owner/announcements', {
    method: 'POST',
    headers: {
      ...ownerHeaders(did, accessJwt, ownerKey),
      'content-type': 'application/json',
    },
    body: JSON.stringify(input),
  })
  return d.announcement
}

export async function deleteAnnouncement(
  did: string,
  accessJwt: string,
  id: string,
  ownerKey?: string,
): Promise<void> {
  await req(`/v1/owner/announcements/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: ownerHeaders(did, accessJwt, ownerKey),
  })
}
