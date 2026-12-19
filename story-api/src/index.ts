import {legalResponse} from './legal'

/**
 * story-api — خادم معزول لشاشتي «التوافقات» و«المخططات».
 *
 * قوانين الوصول مطابقة لفون إكس:
 *  - كل شيء بالأيام: صفر يوم متبقٍّ = لا تصفح، ويُعاد السبب (402).
 *  - المالك يفتح دائماً (مفتاح STORY_OWNER_KEY).
 *  - قفل المالك لكل قسم يُحترم.
 *  - حصص يومية للتوافقات وفتح المخططات (429 مع السبب).
 *  - كل طلب يحتاج جلسة AT Protocol صالحة + اشتراكاً فعّالاً.
 *  - لا روابط عامة للملفات: تُقدَّم من R2 عبر العامل فقط بعد التحقق والحصة.
 */
interface Env {
  STORY_DB: D1Database
  STORY_SCHEMATICS: R2Bucket
  STORY_QUOTA: KVNamespace
  STORY_OWNER_KEY: string
  AUTO_TRIAL_DAYS: string
  STORY_SIGN_KEY?: string
}

const DAY = 86_400_000

// فهرس المخططات يخزّن المسار بعد `clean/` (المكتبة المنزوعة الشعار). قراءة R2
// تُعيد البادئة كي يعمل مع الروابط القديمة التي تحملها أصلاً.
const r2Key = (k: string) => (k.startsWith('clean/') ? k : `clean/${k}`)

/**
 * مسارات مرشّحة لمفتاح مخطط. الفهرس (story_schem_index) بُني من مصدر خارجي،
 * وبعض العلامات مخزّنة بمسار مختلف عن `clean/<key>` فتأتي «غير موجود» رغم
 * وجودها. نجرّب الأشكال المعروفة بالترتيب قبل إعلان الفشل.
 */
function schemCandidates(k: string): string[] {
  const out: string[] = []
  const add = (v: string) => {
    if (v && !out.includes(v)) out.push(v)
  }
  const bare = String(k || '').replace(/^\/+/, '')
  if (!bare) return out
  add(r2Key(bare))
  add(bare)
  add(`schem/${bare}`)
  add(`schematics/${bare}`)
  add(`clean/schem/${bare}`)
  add(`clean/schematics/${bare}`)
  if (bare.includes('%')) {
    try {
      const dec = decodeURIComponent(bare)
      add(r2Key(dec))
      add(dec)
    } catch {
      /* ترميز تالف: نتجاهل الشكل المفكوك. */
    }
  }
  return out
}

async function getSchemObject(env: Env, key: string) {
  for (const path of schemCandidates(key)) {
    const obj = await env.STORY_SCHEMATICS.get(path)
    if (obj) return {obj, path}
  }
  return null
}

function fileExt(k: string): string {
  const m = /\.([a-z0-9]+)$/i.exec(k)
  return (m ? m[1] : '').toLowerCase()
}

function contentTypeOf(k: string): string {
  const e = fileExt(k)
  if (e === 'pdf') return 'application/pdf'
  if (e === 'png') return 'image/png'
  if (e === 'jpg' || e === 'jpeg') return 'image/jpeg'
  if (e === 'webp') return 'image/webp'
  if (e === 'gif') return 'image/gif'
  return 'application/octet-stream'
}

const BRAND_LABELS: Record<string, string> = {
  xiaomi: 'Xiaomi',
  realme: 'Realme',
  huawei: 'Huawei',
  samsung: 'Samsung',
  infinix: 'Infinix',
  google: 'Google',
  itel: 'Itel',
  meizu: 'Meizu',
  motorola: 'Motorola',
  nokia: 'Nokia',
  one_plus: 'OnePlus',
  reno: 'Reno',
  sony: 'Sony',
  vivo: 'Vivo',
  zte: 'ZTE',
  redmi: 'Redmi',
  poco: 'Poco',
  oppo: 'Oppo',
  tecno: 'Tecno',
  honor: 'Honor',
  apple: 'Apple',
  iphone: 'iPhone',
}

const BRAND_MEMBERS: Record<string, string[]> = {
  xiaomi: ['Redmi', 'Poco'],
  infinix: ['Tecno'],
}

function brandKey(file: string): string {
  return String(file || '')
    .replace(/^\d+/, '')
    .replace(/\.json$/i, '')
    .toLowerCase()
}

class HttpError extends Error {
  status: number
  extra: Record<string, unknown>
  constructor(
    status: number,
    message: string,
    extra: Record<string, unknown> = {},
  ) {
    super(message)
    this.status = status
    this.extra = extra
  }
}

const CORS: Record<string, string> = {
  'access-control-allow-origin': '*',
  /*
   * x-install-id و x-app-version يُرسلان مع كل طلب، وبدون ذكرهما هنا يرفض
   * المتصفح الطلب كله قبل إرساله (Failed to fetch) — يعمل على الجوال فقط
   * لأنه لا يطبّق CORS.
   */
  'access-control-allow-headers':
    'authorization,content-type,x-did,x-owner-key,x-install-id,x-app-version',
  'access-control-max-age': '86400',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {'content-type': 'application/json; charset=utf-8', ...CORS},
  })
}

/**
 * Streams a build artifact from R2. The desktop installers are ~96MB, so the
 * body goes out as a stream and never lands in worker memory.
 */
async function r2Download(
  req: Request,
  env: Env,
  key: string,
  filename: string,
  contentType: string,
): Promise<Response> {
  const obj = await env.STORY_SCHEMATICS.get(key)
  if (!obj) throw new HttpError(404, 'الملف غير موجود')
  const headers = new Headers()
  obj.writeHttpMetadata(headers)
  headers.set('content-type', contentType)
  headers.set('content-disposition', `attachment; filename="${filename}"`)
  headers.set('cache-control', 'public, max-age=300')
  headers.set('etag', obj.httpEtag)
  headers.set('content-length', String(obj.size))
  headers.set('access-control-allow-origin', '*')
  return new Response(req.method === 'HEAD' ? null : obj.body, {headers})
}

function daysLeft(expiresAt: number): number {
  if (!expiresAt || expiresAt <= 0) return 0
  return Math.max(0, Math.ceil((expiresAt - Date.now()) / DAY))
}

async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))
  return [...new Uint8Array(buf)]
    .map(b => b.toString(16).padStart(2, '0'))
    .join('')
}

async function resolvePds(did: string): Promise<string | null> {
  try {
    let url: string
    if (did.startsWith('did:plc:')) url = `https://plc.directory/${did}`
    else if (did.startsWith('did:web:')) {
      const host = decodeURIComponent(did.slice(8)).replace(/:/g, '/')
      url = `https://${host}/.well-known/did.json`
    } else return null
    const r = await fetch(url, {headers: {accept: 'application/json'}})
    if (!r.ok) return null
    const doc = (await r.json()) as {
      service?: Array<{id?: string; type?: string; serviceEndpoint?: string}>
    }
    const svc = (doc.service || []).find(
      s => s.id === '#atproto_pds' || s.type === 'AtprotoPersonalDataServer',
    )
    return typeof svc?.serviceEndpoint === 'string' ? svc.serviceEndpoint : null
  } catch {
    return null
  }
}

async function verifySession(
  did: string,
  jwt: string,
): Promise<{did: string; handle: string} | null> {
  if (!did || !jwt) return null
  const pds = await resolvePds(did)
  if (!pds) return null
  try {
    const r = await fetch(
      `${pds.replace(/\/$/, '')}/xrpc/com.atproto.server.getSession`,
      {
        headers: {authorization: `Bearer ${jwt}`},
      },
    )
    if (!r.ok) return null
    const d = (await r.json()) as {did?: string; handle?: string}
    if (d?.did !== did) return null
    return {did, handle: String(d.handle || '')}
  } catch {
    return null
  }
}

async function cachedVerify(env: Env, did: string, jwt: string) {
  const h = await sha256(jwt)
  const k = `sess:${did}:${h}`
  const cached = await env.STORY_QUOTA.get(k)
  if (cached) {
    try {
      return JSON.parse(cached) as {did: string; handle: string}
    } catch {
      /* ignore */
    }
  }
  const v = await verifySession(did, jwt)
  if (v) await env.STORY_QUOTA.put(k, JSON.stringify(v), {expirationTtl: 300})
  return v
}

function authHeaders(req: Request) {
  const did = String(req.headers.get('x-did') || '')
  const auth = String(req.headers.get('authorization') || '')
  const jwt = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  return {did, jwt}
}

async function rateLimit(
  env: Env,
  key: string,
  limit: number,
  windowSec: number,
) {
  const bucket = Math.floor(Date.now() / (windowSec * 1000))
  const k = `rl:${key}:${bucket}`
  const n = parseInt((await env.STORY_QUOTA.get(k)) || '0', 10) + 1
  await env.STORY_QUOTA.put(k, String(n), {expirationTtl: windowSec * 2})
  if (n > limit)
    throw new HttpError(429, 'طلبات كثيرة — حاول بعد قليل', {
      retry_after: windowSec,
    })
}

/**
 * مقارنة ثابتة الزمن لمفتاح المالك: نشرة SHA-256 للقيمتين ثم XOR بايتي،
 * حتى لا يستنتج المهاجم المفتاح من فروق زمن الرفض.
 */
async function safeEqual(a: string, b: string): Promise<boolean> {
  if (!a || !b) return false
  const [ha, hb] = await Promise.all([
    crypto.subtle.digest('SHA-256', TE.encode(a)),
    crypto.subtle.digest('SHA-256', TE.encode(b)),
  ])
  const x = new Uint8Array(ha)
  const y = new Uint8Array(hb)
  let diff = x.length ^ y.length
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i]
  return diff === 0
}

const TE = new TextEncoder()

async function hmacHex(env: Env, msg: string): Promise<string> {
  const secret = env.STORY_SIGN_KEY || env.STORY_OWNER_KEY || 'story-dev'
  const key = await crypto.subtle.importKey(
    'raw',
    TE.encode(secret),
    {name: 'HMAC', hash: 'SHA-256'},
    false,
    ['sign'],
  )
  const sig = await crypto.subtle.sign('HMAC', key, TE.encode(msg))
  return Array.from(new Uint8Array(sig), b =>
    b.toString(16).padStart(2, '0'),
  ).join('')
}

const sigPayload = (u: {
  did: string
  plan: string | null
  expires_at: number
  revoked?: number
}) =>
  `${u.did}|${u.plan || ''}|${Number(u.expires_at) || 0}|${Number(u.revoked || 0)}`
const signUser = (
  env: Env,
  u: {did: string; plan: string | null; expires_at: number; revoked?: number},
) => hmacHex(env, 'u:' + sigPayload(u))

async function saveUserSig(env: Env, did: string) {
  const u = await userRow(env, did)
  if (!u) return
  await env.STORY_DB.prepare('UPDATE story_users SET sig=? WHERE did=?')
    .bind(await signUser(env, u), did)
    .run()
}

/**
 * منشورات مستخدمي التطبيق، ليظهر ما ينشرونه في تبويب «هواتف» دون انتظار
 * فهرس البحث. تُخزَّن دقيقة واحدة لأن النداء الواحد يستهلك ٢٥ طلبًا خارجيًا.
 */
const COMMUNITY_CACHE_KEY = 'community:feed:v2'
const COMMUNITY_USERS = 200
const COMMUNITY_POSTS = 300
const COMMUNITY_WINDOW = 30 * DAY

const AD_PREFIX = 'ads/'
const AD_MAX_BYTES = 2 * 1024 * 1024
const AD_EXT_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
}

export interface Announcement {
  id: string
  title: string
  subtitle: string
  linkUrl: string
  imageUrl: string
  active: boolean
  order: number
  createdAt: string
}

function newAdId(): string {
  return `ad_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`
}

function cleanText(value: unknown, max: number): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

function cleanLink(value: unknown): string {
  const url = cleanText(value, 500)
  if (!url) return ''
  if (!/^https?:\/\//i.test(url))
    throw new HttpError(400, 'الرابط يجب أن يبدأ بـ http')
  return url
}

/** الإعلانات النشطة فقط، الأحدث أولاً. */
async function listAnnouncements(env: Env): Promise<Announcement[]> {
  const rows = await env.STORY_DB.prepare(
    'SELECT id, json FROM story_announcements',
  ).all<{id: string; json: string}>()
  const out: Announcement[] = []
  for (const row of rows.results || []) {
    try {
      const parsed = JSON.parse(row.json) as Announcement
      if (parsed.active === false) continue
      out.push({...parsed, id: row.id})
    } catch {}
  }
  return out.sort((a, b) => (b.order || 0) - (a.order || 0))
}

async function serveAdImage(env: Env, name: string): Promise<Response> {
  if (!/^[A-Za-z0-9_-]{1,64}\.(png|jpe?g|webp|gif)$/.test(name)) {
    throw new HttpError(404, 'غير موجود')
  }
  const obj = await env.STORY_SCHEMATICS.get(AD_PREFIX + name)
  if (!obj) throw new HttpError(404, 'غير موجود')
  const headers = new Headers()
  obj.writeHttpMetadata(headers)
  headers.set(
    'content-type',
    AD_EXT_MIME[fileExt(name)] || 'application/octet-stream',
  )
  headers.set('cache-control', 'public, max-age=86400')
  headers.set('etag', obj.httpEtag)
  headers.set('access-control-allow-origin', '*')
  headers.set('x-content-type-options', 'nosniff')
  return new Response(obj.body, {headers})
}

/** فك ترميز base64 بحلقة بسيطة: أسرع وأخف من Uint8Array.from على الصور الكبيرة. */
function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

async function createAnnouncement(
  env: Env,
  body: Record<string, unknown>,
): Promise<Announcement> {
  const title = cleanText(body.title, 120)
  if (!title) throw new HttpError(400, 'العنوان مطلوب')
  const subtitle = cleanText(body.subtitle, 240)
  const linkUrl = cleanLink(body.linkUrl)
  const id = newAdId()

  let imageUrl = cleanText(body.imageUrl, 500)
  const imageB64 = typeof body.imageB64 === 'string' ? body.imageB64 : ''
  if (imageB64) {
    const ext = String(body.imageExt ?? 'png')
      .toLowerCase()
      .replace(/[^a-z]/g, '')
    if (!AD_EXT_MIME[ext]) throw new HttpError(400, 'صيغة الصورة غير مدعومة')
    const bytes = b64ToBytes(imageB64)
    if (!bytes.length) throw new HttpError(400, 'الصورة فارغة')
    if (bytes.length > AD_MAX_BYTES)
      throw new HttpError(413, 'الصورة كبيرة (أقصى 4MB)')
    const name = `${id}.${ext}`
    await env.STORY_SCHEMATICS.put(AD_PREFIX + name, bytes, {
      httpMetadata: {contentType: AD_EXT_MIME[ext]},
    })
    imageUrl = `/v1/ads/${name}`
  }
  if (imageUrl && !/^(https?:\/\/|\/v1\/ads\/)/i.test(imageUrl)) {
    throw new HttpError(400, 'رابط الصورة غير صالح')
  }

  const ad: Announcement = {
    id,
    title,
    subtitle,
    linkUrl,
    imageUrl,
    active: true,
    order: Date.now(),
    createdAt: new Date().toISOString(),
  }
  await env.STORY_DB.prepare(
    'INSERT OR REPLACE INTO story_announcements (id, json) VALUES (?,?)',
  )
    .bind(id, JSON.stringify(ad))
    .run()
  await logEvent(env, '', 'announcement-add', JSON.stringify({id, title}))
  return ad
}

async function deleteAnnouncement(env: Env, id: string): Promise<void> {
  const row = await env.STORY_DB.prepare(
    'SELECT json FROM story_announcements WHERE id=?',
  )
    .bind(id)
    .first<{json: string}>()
  if (!row) throw new HttpError(404, 'الإعلان غير موجود')
  await env.STORY_DB.prepare('DELETE FROM story_announcements WHERE id=?')
    .bind(id)
    .run()
  try {
    const parsed = JSON.parse(row.json) as Announcement
    const m = /^\/v1\/ads\/([A-Za-z0-9_-]{1,64}\.(?:png|jpe?g|webp|gif))$/.exec(
      parsed.imageUrl || '',
    )
    if (m) await env.STORY_SCHEMATICS.delete(AD_PREFIX + m[1])
  } catch {}
  await logEvent(env, '', 'announcement-remove', JSON.stringify({id}))
}

async function communityFeed(env: Env, fresh = false, viewerDid?: string) {
  if (!fresh) {
    const cached = await env.STORY_QUOTA.get(COMMUNITY_CACHE_KEY)
    if (cached)
      return JSON.parse(cached) as {posts: unknown[]; updated_at: number}
  }

  const rows = await env.STORY_DB.prepare(
    "SELECT did FROM story_users WHERE did LIKE 'did:%' ORDER BY COALESCE(device_at, 0) DESC LIMIT ?",
  )
    .bind(COMMUNITY_USERS)
    .all<{did: string}>()

  const dids = (rows.results || []).map(r => r.did)
  if (viewerDid && !dids.includes(viewerDid)) dids.unshift(viewerDid)

  const since = Date.now() - COMMUNITY_WINDOW
  const posts: Record<string, unknown>[] = []

  await Promise.all(
    dids.map(async did => {
      try {
        const res = await fetch(
          `https://api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed?actor=${encodeURIComponent(did)}&limit=10&filter=posts_no_replies`,
        )
        if (!res.ok) return
        const data = (await res.json()) as {
          feed?: {post?: Record<string, unknown>}[]
        }
        for (const item of data.feed || []) {
          const post = item.post
          if (!post || typeof post.uri !== 'string') continue
          const record = post.record as {createdAt?: string} | undefined
          const at = Date.parse(record?.createdAt || '')
          if (!Number.isFinite(at) || at < since) continue
          posts.push(post)
        }
      } catch {}
    }),
  )

  const seen = new Set<string>()
  const unique = posts
    .filter(p => {
      const uri = String(p.uri)
      if (seen.has(uri)) return false
      seen.add(uri)
      return true
    })
    .sort((a, b) => {
      const ta = Date.parse((a.record as {createdAt?: string})?.createdAt || '')
      const tb = Date.parse((b.record as {createdAt?: string})?.createdAt || '')
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0)
    })
    .slice(0, COMMUNITY_POSTS)

  const payload = {posts: unique, updated_at: Date.now()}
  // لا نكتب كاش مشتركًا عندما يكون الطلب خاصًا بمستخدم معيّن.
  if (!viewerDid) {
    await env.STORY_QUOTA.put(COMMUNITY_CACHE_KEY, JSON.stringify(payload), {
      expirationTtl: 60,
    })
  }
  return payload
}

async function logEvent(env: Env, did: string, kind: string, payload: string) {
  const last = await env.STORY_DB.prepare(
    'SELECT hash FROM story_sub_events ORDER BY id DESC LIMIT 1',
  ).first<{hash: string}>()
  const prev = last?.hash || ''
  const ts = Date.now()
  const hash = await hmacHex(env, `e:${prev}|${did}|${kind}|${payload}|${ts}`)
  await env.STORY_DB.prepare(
    'INSERT INTO story_sub_events (did,kind,payload,prev_hash,hash,created_at) VALUES (?,?,?,?,?,?)',
  )
    .bind(did, kind, payload, prev, hash, ts)
    .run()
}

async function banTarget(
  env: Env,
  kind: 'did' | 'ip',
  target: string,
  ms: number,
  reason: string,
) {
  if (!target) return
  const now = Date.now()
  const until = ms > 0 ? now + ms : 0
  await env.STORY_DB.prepare(
    'INSERT INTO story_bans (kind,target,reason,until,created_at) VALUES (?,?,?,?,?) ON CONFLICT(kind,target) DO UPDATE SET reason=excluded.reason, until=MAX(story_bans.until, excluded.until), created_at=excluded.created_at',
  )
    .bind(kind, target, reason, until, now)
    .run()
  await logEvent(
    env,
    kind === 'did' ? target : '',
    'ban',
    JSON.stringify({kind, target, reason, until}),
  )
}

async function assertNotBanned(env: Env, kind: 'did' | 'ip', target: string) {
  if (!target) return
  const row = await env.STORY_DB.prepare(
    'SELECT reason,until FROM story_bans WHERE kind=? AND target=?',
  )
    .bind(kind, target)
    .first<{reason: string; until: number}>()
  if (!row) return
  if (row.until && row.until < Date.now()) {
    await env.STORY_DB.prepare(
      'DELETE FROM story_bans WHERE kind=? AND target=?',
    )
      .bind(kind, target)
      .run()
    return
  }
  throw new HttpError(403, 'تم إيقاف الوصول لهذا الحساب', {
    banned: true,
    until: row.until,
    reason: row.reason,
  })
}

async function hourBump(env: Env, key: string): Promise<number> {
  const bucket = Math.floor(Date.now() / 3_600_000)
  const k = `hr:${key}:${bucket}`
  const n = parseInt((await env.STORY_QUOTA.get(k)) || '0', 10) + 1
  await env.STORY_QUOTA.put(k, String(n), {expirationTtl: 7200})
  return n
}

// كاشف السحب الجماعي: الاستخدام العادي يفتح ملفات قليلة، أما تفريغ الأرشيف
// فيظهر كعشرات الملفات المختلفة في ساعة واحدة أو قفز سريع بين الشركات.
const SCHEM_HOUR_FILES = 40
const SCHEM_TENMIN_BRANDS = 6

async function detectSchemBulk(env: Env, did: string): Promise<void> {
  const now = Date.now()
  const hour = await env.STORY_DB.prepare(
    'SELECT COUNT(DISTINCT key) AS n FROM story_schem_log WHERE did=? AND ts > ?',
  )
    .bind(did, now - 3_600_000)
    .first<{n: number}>()
  if (Number(hour?.n || 0) > SCHEM_HOUR_FILES) {
    await logEvent(env, did, 'schem-bulk', `hour=${hour?.n}`)
    await banTarget(env, 'did', did, DAY, 'سحب مخططات جماعي')
    throw new HttpError(429, 'تم إيقاف الوصول 24 ساعة لسحب غير طبيعي للمخططات')
  }
  const brands = await env.STORY_DB.prepare(
    "SELECT COUNT(DISTINCT substr(key,1,instr(key,'/')-1)) AS n FROM story_schem_log WHERE did=? AND ts > ? AND instr(key,'/')>0",
  )
    .bind(did, now - 600_000)
    .first<{n: number}>()
  if (Number(brands?.n || 0) > SCHEM_TENMIN_BRANDS) {
    await logEvent(env, did, 'schem-bulk', `brands10m=${brands?.n}`)
    await banTarget(env, 'did', did, DAY, 'تنقّل سريع بين شركات لسحب المخططات')
    throw new HttpError(429, 'تم إيقاف الوصول 24 ساعة لسحب غير طبيعي للمخططات')
  }
}

async function guardHourly(
  env: Env,
  did: string,
  ip: string,
  kind: 'files' | 'compat' | 'list',
) {
  const limit = kind === 'files' ? 250 : 300
  if ((await hourBump(env, `${kind}:${did}`)) === limit + 1) {
    await banTarget(env, 'did', did, DAY, `تجاوز الحد الساعي (${kind})`)
  }
  if (ip && (await hourBump(env, `${kind}ip:${ip}`)) === limit * 2 + 1) {
    await banTarget(env, 'ip', ip, DAY, `تجاوز الحد الساعي (${kind})`)
  }
}

// ربط الجهاز بالحساب. الجدول يُنشأ عند أول استخدام كي تعمل الحماية قبل الهجرة.
let devicesReady: Promise<void> | null = null

async function ensureDevicesTable(env: Env): Promise<void> {
  if (!devicesReady) {
    devicesReady = env.STORY_DB.prepare(
      `CREATE TABLE IF NOT EXISTS story_devices (
         install_id TEXT PRIMARY KEY,
         did TEXT NOT NULL,
         first_at INTEGER NOT NULL,
         last_at INTEGER NOT NULL
       )`,
    )
      .run()
      .then(() => undefined)
      .catch(() => {
        devicesReady = null
      })
  }
  return devicesReady
}

/*
 * حساب واحد يخدم جهازين في آن واحد: الهاتف والحاسوب. الجهاز الثالث يطرد
 * أقدم جهاز بعد مهلة النقل نفسها، فلا يصير الحد عائقًا أمام استخدام عادي.
 */
const MAX_DEVICES_PER_ACCOUNT = 2
const DEVICE_MOVE_LIMIT = 3

async function loadUserChecked(
  env: Env,
  did: string,
  handle: string,
  trialDays: number,
  installId: string,
): Promise<UserRow> {
  await assertNotBanned(env, 'did', did)
  if (!installId) throw new HttpError(403, 'حدّث التطبيق لتفعيل حماية الجهاز')
  await ensureDevicesTable(env)

  /*
   * الجهاز قد يخدم أكثر من حساب (تسجيل دخول بحساب ثانٍ على نفس الهاتف)، لكن
   * التجربة تُمنح مرة واحدة لكل جهاز — وإلا صار إنشاء حساب جديد كل ثلاثة أيام
   * وسيلة لفتح كل المحتوى مجانًا.
   */
  const knownDevice = await env.STORY_DB.prepare(
    'SELECT did FROM story_devices WHERE install_id=?',
  )
    .bind(installId)
    .first<{did: string}>()

  let user = await userRow(env, did)
  if (!user)
    user = await ensureUser(env, did, handle, knownDevice ? 0 : trialDays)

  const boundDevices = await env.STORY_DB.prepare(
    'SELECT install_id FROM story_devices WHERE did=? ORDER BY last_at DESC',
  )
    .bind(did)
    .all<{install_id: string}>()
  const boundIds = (boundDevices.results ?? []).map(row => row.install_id)
  const isKnownDevice = boundIds.includes(installId)

  if (!isKnownDevice && boundIds.length >= MAX_DEVICES_PER_ACCOUNT) {
    /*
     * الجهاز الزائد عن الحد يطرد أقدم جهاز. الانتظار 24 ساعة يمنع مشاركة
     * الاشتراك بين الأصدقاء، وعدّاد النقل يوقف من يبدّل الأجهزة بلا توقف.
     * حساب المالك مستثنى: تغيّر install_id على الجهاز نفسه (إعادة تثبيت أو
     * مسح بيانات) ليس نقل جهاز، فلا يُحظر ولا ينتظر.
     */
    const isOwner = (await getSettings(env)).ownerDids.includes(did)
    const boundAt = Number(user.device_at || 0)
    const waited = boundAt ? Date.now() - boundAt : Number.POSITIVE_INFINITY
    if (!isOwner) {
      if (waited < DAY) {
        await logEvent(env, did, 'device-mismatch', installId)
        throw new HttpError(
          403,
          'الحساب مربوط بجهازين — يمكن ربط جهاز جديد بعد 24 ساعة',
          {
            device_bound: true,
          },
        )
      }
      const moves = await env.STORY_DB.prepare(
        "SELECT COUNT(*) AS n FROM story_sub_events WHERE did=? AND kind='device-migrate' AND created_at > ?",
      )
        .bind(did, Date.now() - 30 * DAY)
        .first<{n: number}>()
      if (Number(moves?.n || 0) >= DEVICE_MOVE_LIMIT) {
        await logEvent(env, did, 'device-move-abuse', installId)
        await banTarget(
          env,
          'did',
          did,
          7 * DAY,
          'نقل الربط بين أجهزة أكثر من 3 مرات في 30 يوماً',
        )
        throw new HttpError(
          403,
          'تم إيقاف الحساب لتكرار نقل الجهاز بين الهواتف',
        )
      }
    }
    const evicted = boundIds[boundIds.length - 1]
    await env.STORY_DB.prepare(
      'DELETE FROM story_devices WHERE install_id=? AND did=?',
    )
      .bind(evicted, did)
      .run()
    await logEvent(
      env,
      did,
      'device-migrate',
      JSON.stringify({from: evicted, to: installId}),
    )
  }

  if (user.device_id !== installId) {
    const kind = user.device_id ? 'device-switch' : 'device-bind'
    await env.STORY_DB.prepare(
      'UPDATE story_users SET device_id=?, device_at=? WHERE did=?',
    )
      .bind(installId, Date.now(), did)
      .run()
    await logEvent(env, did, kind, installId)
    user = {...user, device_id: installId, device_at: Date.now()}
  }

  const now = Date.now()
  await env.STORY_DB.prepare(
    'INSERT INTO story_devices (install_id,did,first_at,last_at) VALUES (?,?,?,?) ' +
      'ON CONFLICT(install_id) DO UPDATE SET last_at=excluded.last_at',
  )
    .bind(installId, did, now, now)
    .run()

  const expected = await signUser(env, user)
  if (user.sig && user.sig !== expected) {
    await logEvent(
      env,
      did,
      'tamper',
      JSON.stringify({plan: user.plan, expires_at: user.expires_at}),
    )
    await banTarget(env, 'did', did, 7 * DAY, 'تلاعب ببيانات الاشتراك')
    throw new HttpError(403, 'تم رصد تلاعب بالاشتراك — أوقف الحساب')
  }
  if (!user.sig) {
    await env.STORY_DB.prepare('UPDATE story_users SET sig=? WHERE did=?')
      .bind(expected, did)
      .run()
  }
  return user
}

interface Settings {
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

async function getSettings(env: Env): Promise<Settings> {
  const row = await env.STORY_DB.prepare(
    "SELECT json FROM story_settings WHERE id='main'",
  ).first<{
    json: string
  }>()
  const s = row ? (JSON.parse(row.json) as Record<string, unknown>) : {}
  return {
    compatPerDay: Math.max(0, Math.floor(Number(s.compatPerDay ?? 0) || 0)),
    schemPerDay: Math.max(0, Math.floor(Number(s.schemPerDay ?? 0) || 0)),
    trialDays: Math.max(
      0,
      Math.floor(Number(s.trialDays ?? Number(env.AUTO_TRIAL_DAYS || 7)) || 0),
    ),
    compatLocked: !!s.compatLocked,
    schematicsLocked: !!s.schematicsLocked,
    freeAccess: !!s.freeAccess,
    ownerDids: Array.isArray(s.ownerDids)
      ? (s.ownerDids as unknown[]).map(String)
      : [],
    supportUrl: typeof s.supportUrl === 'string' ? s.supportUrl : '',
    blockedVersions: Array.isArray(s.blockedVersions)
      ? Array.from(
          new Set(
            (s.blockedVersions as unknown[])
              .map(v => String(v).trim().slice(0, 40))
              .filter(Boolean),
          ),
        )
      : [],
  }
}

/** رابط صفحة التطبيق في Google Play الذي يفتحه زر التحديث. */
const PLAY_URL =
  'https://play.google.com/store/apps/details?id=com.xapphamza.phonex'

/**
 * بوابة الإصدار: النسخة الموقوفة تُطلب منها التحديث فورًا.
 * يقبل رقم البناء وحده (67) أو الرقم الكامل (1.140.0.67).
 */
function versionGate(
  settings: Settings,
  req: Request,
  isOwner: boolean,
): Record<string, unknown> {
  /* المالك لا يُحجب أبدًا، وإلا فقد القدرة على رفع الإيقاف عن نفسه. */
  if (isOwner) return {}
  const version = String(req.headers.get('x-app-version') || '')
    .trim()
    .slice(0, 40)
  if (!version) return {}
  const hit = settings.blockedVersions.some(
    v => v === version || version.endsWith(`.${v}`),
  )
  return hit ? {blocked: true, update_url: PLAY_URL} : {}
}

interface UserRow {
  did: string
  handle: string
  plan: string | null
  expires_at: number
  created_at: number
  updated_at: number
  sig?: string | null
  revoked?: number
  device_id?: string | null
  device_at?: number | null
}

interface FileTok {
  did: string
  key: string
  exp: number
  ip?: string
  uah?: string
  uses?: number
}

async function userRow(env: Env, did: string) {
  return env.STORY_DB.prepare('SELECT * FROM story_users WHERE did=?')
    .bind(did)
    .first<UserRow>()
}

async function ensureUser(
  env: Env,
  did: string,
  handle: string,
  trialDays: number,
) {
  const now = Date.now()
  const exp = trialDays > 0 ? now + trialDays * DAY : now
  await env.STORY_DB.prepare(
    'INSERT OR IGNORE INTO story_users (did,handle,plan,expires_at,created_at,updated_at) VALUES (?,?,?,?,?,?)',
  )
    .bind(did, handle, trialDays > 0 ? 'trial' : null, exp, now, now)
    .run()
  const u = (await userRow(env, did)) as UserRow
  if (u && !u.sig) await saveUserSig(env, did)
  return u
}

function subInfo(user: UserRow | null) {
  const exp = Number(user?.expires_at || 0)
  const days = daysLeft(exp)
  const active = days > 0
  return {
    plan: user?.plan || null,
    expires_at: exp,
    days_left: days,
    active,
    reason: active ? '' : 'انتهى الاشتراك — المتبقي 0 يوم',
  }
}

async function requireActive(req: Request, env: Env) {
  const {did, jwt} = authHeaders(req)
  const v = await cachedVerify(env, did, jwt)
  if (!v) throw new HttpError(401, 'جلسة غير صالحة')
  const settings = await getSettings(env)
  const installId = String(req.headers.get('x-install-id') || '').slice(0, 128)
  const user = await loadUserChecked(
    env,
    did,
    v.handle,
    settings.trialDays,
    installId,
  )
  if (Number(user.revoked || 0) === 1)
    throw new HttpError(403, 'تم إيقاف الاشتراك', {revoked: true})
  const info = subInfo(user)
  if (!info.active)
    throw new HttpError(402, info.reason, {days_left: 0, subscription: info})
  return {did, handle: v.handle, user, settings, info}
}

// سقف أمان يُطبَّق حين يترك المالك الحصة صفراً («غير محدودة»): يكفي الاستخدام
// البشري ويمنع تفريغ قاعدة التوافقات أو أرشيف المخططات في جلسة واحدة.
const HARD_COMPAT_DAY = 600
const HARD_SCHEM_DAY = 200

async function consumeQuota(
  env: Env,
  did: string,
  field: 'compat_searches' | 'schem_opens',
  limit: number,
  hardCap = 0,
  exempt = false,
) {
  if (exempt) return
  const cap = limit > 0 ? limit : hardCap
  if (cap <= 0) return
  const day = new Date().toISOString().slice(0, 10)
  await env.STORY_DB.prepare(
    'INSERT OR IGNORE INTO story_quota (did,day) VALUES (?,?)',
  )
    .bind(did, day)
    .run()
  const res = await env.STORY_DB.prepare(
    `UPDATE story_quota SET ${field} = ${field} + 1 WHERE did=? AND day=? AND ${field} + 1 <= ?`,
  )
    .bind(did, day, cap)
    .run()
  if (!res.meta.changes)
    throw new HttpError(429, 'نفدت الحصة اليومية', {limit: cap})
}

const normalize = (s: string) =>
  String(s)
    .replace(/\u200b/g, '')
    .replace(/[\u200e\u200f\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/^(model|موديل)\s*:\s*/i, '')
    .trim()
    .toLowerCase()
const squash = (s: string) => normalize(s).replace(/[\s\-_/\\.,+()]+/g, '')

function scoreKey(key: string, q: string) {
  if (key === q) return 0
  if (key.startsWith(q)) return 1
  if (key.includes(' ' + q)) return 2
  if (key.includes(q)) return 3
  return 99
}

// ── تعديلات المالك على التوافقات ──
//
// الطبقة فوق `story_compat`: المصدر الأساسي لا يُمسّ. الحذف علامة، والتعديل
// دمج على أي تعديل سابق، والإضافة صفّ مستقل. كل حقل يُفلتَر باسمه وقيمته.

const COMPAT_TYPES = ['SCREEN', 'BATTERY', 'GLASS', 'INCASSABLE']
const COMPAT_MAX_MODELS = 60
const COMPAT_MAX_MODEL_LEN = 80
const COMPAT_MAX_SUB_LEN = 60
const COMPAT_MAX_NOTE_LEN = 200

function splitModelLines(v: unknown): string[] {
  return String(v ?? '')
    .split(/[\n\r]+/)
    .map(s => s.trim())
    .filter(Boolean)
}

function normalizeModel(s: string): string {
  return String(s)
    .toLowerCase()
    .replace(/[\s\-_]+/g, '')
}

function sanitizeModels(list: string[]): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const raw of list) {
    const m = String(raw)
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, COMPAT_MAX_MODEL_LEN)
    if (!m) continue
    const k = normalizeModel(m)
    if (!k || seen.has(k)) continue
    seen.add(k)
    out.push(m)
    if (out.length >= COMPAT_MAX_MODELS) break
  }
  return out
}

// الجدول يُنشأ عند أول استخدام حتى تعمل الميزة قبل تنفيذ الهجرة يدوياً.
let compatEditsReady: Promise<void> | null = null

async function ensureCompatEdits(env: Env): Promise<void> {
  if (!compatEditsReady) {
    compatEditsReady = env.STORY_DB.prepare(
      `CREATE TABLE IF NOT EXISTS story_compat_edits (
         id TEXT PRIMARY KEY,
         doc_key TEXT NOT NULL,
         brand_file TEXT NOT NULL,
         kind TEXT NOT NULL,
         data TEXT NOT NULL DEFAULT '{}',
         deleted INTEGER NOT NULL DEFAULT 0,
         updated_at TEXT NOT NULL
       )`,
    )
      .run()
      .then(() => undefined)
      .catch(() => {
        compatEditsReady = null
      })
  }
  return compatEditsReady
}

interface CompatEditRow {
  data: Record<string, unknown>
  kind: string
  deleted: boolean
}

function parseEditData(raw: string): Record<string, unknown> {
  try {
    const d = JSON.parse(raw)
    return d && typeof d === 'object' ? (d as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

async function compatEditsFor(
  env: Env,
  brandFile: string,
): Promise<Map<string, CompatEditRow>> {
  await ensureCompatEdits(env)
  const {results} = await env.STORY_DB.prepare(
    'SELECT doc_key,data,kind,deleted FROM story_compat_edits WHERE brand_file=?',
  )
    .bind(brandFile)
    .all<{doc_key: string; data: string; kind: string; deleted: number}>()
  const map = new Map<string, CompatEditRow>()
  for (const r of results || []) {
    map.set(r.doc_key, {
      data: parseEditData(r.data),
      kind: r.kind,
      deleted: !!r.deleted,
    })
  }
  return map
}

async function compatEditsAll(
  env: Env,
): Promise<Map<string, Map<string, CompatEditRow>>> {
  await ensureCompatEdits(env)
  const {results} = await env.STORY_DB.prepare(
    'SELECT brand_file,doc_key,data,kind,deleted FROM story_compat_edits',
  ).all<{
    brand_file: string
    doc_key: string
    data: string
    kind: string
    deleted: number
  }>()
  const out = new Map<string, Map<string, CompatEditRow>>()
  for (const r of results || []) {
    let m = out.get(r.brand_file)
    if (!m) {
      m = new Map()
      out.set(r.brand_file, m)
    }
    m.set(r.doc_key, {
      data: parseEditData(r.data),
      kind: r.kind,
      deleted: !!r.deleted,
    })
  }
  return out
}

async function compatTypes(env: Env): Promise<string[]> {
  const {results} = await env.STORY_DB.prepare(
    "SELECT doc_key FROM story_compat_edits WHERE kind='cat' AND deleted=0",
  ).all<{doc_key: string}>()
  const extra = (results || []).map(r => r.doc_key.replace(/^type_/, ''))
  return [...new Set<string>([...COMPAT_TYPES, ...extra])]
}

async function assertCompatType(env: Env, v: unknown): Promise<string> {
  const t = String(v || '')
    .trim()
    .toUpperCase()
    .slice(0, 24)
  if (!t) throw new HttpError(400, 'نوع القطعة مطلوب')
  if (!(await compatTypes(env)).includes(t)) {
    throw new HttpError(400, 'نوع قطعة غير معروف')
  }
  return t
}

interface CompatRow {
  id: string | number
  brand: string
  brand_file: string
  component_type: string
  models: string
  sub: string
}

function parseModels(raw: string): string[] {
  try {
    const v = JSON.parse(raw || '[]')
    return Array.isArray(v) ? v.filter(m => typeof m === 'string') : []
  } catch {
    return []
  }
}

function visibleModels(models: string[]): string[] {
  return models.filter(m => m.length > 1 && !m.startsWith('model:'))
}

/** يدمج صفوف المصدر مع طبقة المالك لنفس الشركة، ويضيف صفوفه الجديدة. */
function mergeCompatRows(
  base: CompatRow[],
  edits: Map<string, CompatEditRow>,
  brandFile?: string,
): CompatRow[] {
  const rows: CompatRow[] = []
  for (const r of base) {
    const e = edits.get(String(r.id))
    if (!e) {
      rows.push(r)
      continue
    }
    if (e.deleted) continue
    rows.push({
      ...r,
      component_type: String(e.data.componentType ?? r.component_type),
      models: JSON.stringify(
        Array.isArray(e.data.compatibleModels)
          ? (e.data.compatibleModels as string[])
          : parseModels(r.models),
      ),
      sub: String(
        (e.data.subCategory as {name?: string} | undefined)?.name ?? r.sub,
      ),
    })
  }
  for (const [docKey, e] of edits) {
    if (e.kind !== 'new' || e.deleted) continue
    rows.push({
      id: docKey,
      brand: brandFile || '',
      brand_file: brandFile || '',
      component_type: String(e.data.componentType ?? ''),
      models: JSON.stringify(
        Array.isArray(e.data.compatibleModels)
          ? (e.data.compatibleModels as string[])
          : [],
      ),
      sub: String(
        (e.data.subCategory as {name?: string} | undefined)?.name ?? '',
      ),
    })
  }
  return rows
}

function scoreCompatRows(rows: CompatRow[], q: string): CompatRow[] {
  const nq = normalize(q)
  const sq = squash(q)
  const scored: Array<[number, CompatRow]> = []
  for (const r of rows) {
    let best = 99
    for (const m of parseModels(r.models)) {
      const s1 = scoreKey(normalize(m), nq)
      if (s1 < best) best = s1
      if (sq) {
        const s2 = scoreKey(squash(m), sq)
        if (s2 < best) best = s2
      }
      if (best === 0) break
    }
    if (best < 99) scored.push([best, r])
  }
  scored.sort((a, b) => a[0] - b[0])
  return scored.map(x => x[1])
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    try {
      return await handle(req, env)
    } catch (e) {
      if (e instanceof HttpError)
        return json({ok: false, error: e.message, ...e.extra}, e.status)
      return json({ok: false, error: 'خطأ داخلي'}, 500)
    }
  },
}

async function handle(req: Request, env: Env): Promise<Response> {
  const url = new URL(req.url)
  if (req.method === 'OPTIONS')
    return new Response(null, {status: 204, headers: CORS})
  if (req.method !== 'GET' && req.method !== 'POST' && req.method !== 'HEAD') {
    throw new HttpError(405, 'طريقة غير مسموحة')
  }

  const path = url.pathname
  const ip = req.headers.get('cf-connecting-ip') || 'unknown'
  await rateLimit(env, `ip:${ip}`, 90, 60)
  await assertNotBanned(env, 'ip', ip)

  if (path === '/health') return json({ok: true, service: 'story-api'})

  if (path === '/download' || path === '/download/') {
    return new Response(
      `<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>تحميل PhoneX</title>
<body style="font-family:system-ui;background:#0b0b0f;color:#fff;text-align:center;padding:48px 20px">
<h1 style="font-size:26px">تحميل PhoneX</h1>
<p style="color:#9aa0a6">الإصدار 55 — ثبّته فوق النسخة الحالية دون حذف البيانات</p>
<a href="/download/PhoneX.apk" style="display:inline-block;margin-top:24px;padding:16px 36px;background:#1d9bf0;color:#fff;border-radius:999px;text-decoration:none;font-weight:700">تحميل APK</a>
<p style="color:#666;font-size:13px;margin-top:32px">إن لم يبدأ التحميل، اضغط مطوّلاً على الزر ثم «تنزيل الرابط».</p>
</body></html>`,
      {headers: {'content-type': 'text/html; charset=utf-8'}},
    )
  }

  if (path === '/download/PhoneX.apk') {
    return r2Download(
      req,
      env,
      'download/PhoneX.apk',
      'PhoneX.apk',
      'application/vnd.android.package-archive',
    )
  }

  // Standby copy of the desktop installers, used when the GitHub release link
  // is unreachable. Same names as the release assets so the page can swap them.
  if (path === '/dl/windows/setup') {
    return r2Download(
      req,
      env,
      'download/PhoneX-Setup.exe',
      'PhoneX-Setup.exe',
      'application/octet-stream',
    )
  }

  if (path === '/dl/windows/portable') {
    return r2Download(
      req,
      env,
      'download/PhoneX-Portable.exe',
      'PhoneX-Portable.exe',
      'application/octet-stream',
    )
  }

  const legal = legalResponse(path)
  if (legal) return legal

  if (path === '/v1/install' && req.method === 'POST') {
    await rateLimit(env, `install:${ip}`, 10, 60)
    const body = (await req.json().catch(() => ({}))) as {
      installId?: string
      platform?: string
      did?: string
    }
    const id = String(body.installId || '').trim()
    if (id.length < 8 || id.length > 128)
      throw new HttpError(400, 'معرّف التثبيت مطلوب')
    const now = Date.now()
    await env.STORY_DB.prepare(
      'INSERT INTO story_installs (install_id,did,platform,created_at,last_seen) VALUES (?,?,?,?,?) ON CONFLICT(install_id) DO UPDATE SET did=COALESCE(excluded.did, story_installs.did), platform=COALESCE(excluded.platform, story_installs.platform), last_seen=excluded.last_seen',
    )
      .bind(id, body.did || null, body.platform || '', now, now)
      .run()
    return json({ok: true})
  }

  if (path === '/v1/community/feed' && req.method === 'GET') {
    // `fresh=1` يتجاوز الكاش القصير (60 ثانية) عند سحب المستخدم للتحديث،
    // و`did` يضمن ظهور منشورات صاحب الطلب في المقدمة حتى قبل تسجيله في القاعدة.
    const rawDid = url.searchParams.get('did') || ''
    const viewerDid = /^did:(plc|web):[A-Za-z0-9._:%-]{1,200}$/.test(rawDid)
      ? rawDid
      : undefined
    return json(
      await communityFeed(
        env,
        url.searchParams.get('fresh') === '1',
        viewerDid,
      ),
    )
  }

  if (path === '/v1/public/settings') {
    const settings = await getSettings(env)
    return json({
      ok: true,
      supportUrl: settings.supportUrl,
      trialDays: settings.trialDays,
    })
  }

  if (path === '/v1/public/announcements' && req.method === 'GET') {
    return json({ok: true, announcements: await listAnnouncements(env)})
  }

  if (path.startsWith('/v1/ads/') && req.method === 'GET') {
    return serveAdImage(env, path.slice('/v1/ads/'.length))
  }

  if (path === '/v1/xapp/session' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as {
      did?: string
      accessJwt?: string
    }
    const v = await verifySession(
      String(body.did || ''),
      String(body.accessJwt || ''),
    )
    if (!v) throw new HttpError(401, 'جلسة غير صالحة')
    const settings = await getSettings(env)
    const iid = String(req.headers.get('x-install-id') || '').slice(0, 128)
    let user = await loadUserChecked(
      env,
      v.did,
      v.handle,
      settings.trialDays,
      iid,
    )
    if (Number(user.revoked || 0) === 1)
      throw new HttpError(403, 'تم إيقاف الاشتراك', {revoked: true})
    if (user.handle !== v.handle) {
      await env.STORY_DB.prepare(
        'UPDATE story_users SET handle=?, updated_at=? WHERE did=?',
      )
        .bind(v.handle, Date.now(), v.did)
        .run()
      user = {...user, handle: v.handle}
    }
    const keyOk = await safeEqual(
      String(req.headers.get('x-owner-key') || ''),
      env.STORY_OWNER_KEY || '',
    )
    return json({
      ok: true,
      did: v.did,
      handle: v.handle,
      is_owner: keyOk || settings.ownerDids.includes(v.did),
      subscription: subInfo(user),
      ...versionGate(
        settings,
        req,
        keyOk || settings.ownerDids.includes(v.did),
      ),
    })
  }

  if (path === '/v1/xapp/subscription') {
    const {did, jwt} = authHeaders(req)
    const v = await cachedVerify(env, did, jwt)
    if (!v) throw new HttpError(401, 'جلسة غير صالحة')
    const settings = await getSettings(env)
    const iid = String(req.headers.get('x-install-id') || '').slice(0, 128)
    let user = await loadUserChecked(
      env,
      did,
      v.handle,
      settings.trialDays,
      iid,
    )
    if (Number(user.revoked || 0) === 1)
      throw new HttpError(403, 'تم إيقاف الاشتراك', {revoked: true})
    if (user.handle !== v.handle) {
      await env.STORY_DB.prepare(
        'UPDATE story_users SET handle=?, updated_at=? WHERE did=?',
      )
        .bind(v.handle, Date.now(), did)
        .run()
      user = {...user, handle: v.handle}
    }
    const keyOk = await safeEqual(
      String(req.headers.get('x-owner-key') || ''),
      env.STORY_OWNER_KEY || '',
    )
    return json({
      ok: true,
      did,
      is_owner: keyOk || settings.ownerDids.includes(did),
      subscription: subInfo(user),
      ...versionGate(settings, req, keyOk || settings.ownerDids.includes(did)),
    })
  }

  if (path.startsWith('/v1/owner/')) return handleOwner(req, env, path, url)

  if (path === '/v1/file-token' && req.method === 'POST') {
    const {did, settings} = await requireActive(req, env)
    if (await isScreensBlocked(env, did))
      throw new HttpError(403, 'تم حظر حسابك من هذه الشاشة')
    if (settings.schematicsLocked)
      throw new HttpError(403, 'المخططات مقفلة من المالك')
    const body = (await req.json().catch(() => ({}))) as {key?: string}
    const key = String(body.key || '')
    if (!key || key.includes('..')) throw new HttpError(400, 'مسار غير صالح')
    await rateLimit(env, `filetok:${did}`, 30, 60)
    await rateLimit(env, `iptok:${ip}`, 20, 60)
    await guardHourly(env, did, ip, 'files')
    await consumeQuota(
      env,
      did,
      'schem_opens',
      settings.schemPerDay,
      HARD_SCHEM_DAY,
      settings.ownerDids.includes(did),
    )
    const token = crypto.randomUUID().replace(/-/g, '')
    const exp = Date.now() + 60_000
    const uah = await hmacHex(
      env,
      'ua:' + (req.headers.get('user-agent') || '').slice(0, 160),
    )
    await env.STORY_QUOTA.put(
      `filetok:${token}`,
      JSON.stringify({did, key, exp, ip, uah, uses: 0}),
      {
        expirationTtl: 120,
      },
    )
    await env.STORY_DB.prepare(
      'INSERT INTO story_schem_log (did,key,ts,ip) VALUES (?,?,?,?)',
    )
      .bind(did, key, Date.now(), ip)
      .run()
    await detectSchemBulk(env, did)
    return json({
      ok: true,
      url: `/v1/f/${token}`,
      ext: fileExt(key),
      expires_in: 60,
    })
  }

  if (path === '/v1/brands') {
    const {did, settings} = await requireActive(req, env)
    await rateLimit(env, `ipb:${ip}`, 40, 60)
    await guardHourly(env, did, ip, 'list')
    if (await isScreensBlocked(env, did))
      throw new HttpError(403, 'تم حظر حسابك من هذه الشاشة')
    if (settings.compatLocked)
      throw new HttpError(403, 'التوافقات مقفلة من المالك')
    const {results} = await env.STORY_DB.prepare(
      'SELECT id,label,file,records FROM story_brands ORDER BY records DESC',
    ).all<{id: string; label: string; file: string; records: number}>()
    const brands = (results || []).map(r => {
      const key = brandKey(r.file)
      return {
        ...r,
        key,
        name: BRAND_LABELS[key] || key,
        members: BRAND_MEMBERS[key] || [],
      }
    })
    return json({ok: true, brands})
  }

  if (path === '/v1/compat') {
    const {did, settings} = await requireActive(req, env)
    if (await isScreensBlocked(env, did))
      throw new HttpError(403, 'تم حظر حسابك من هذه الشاشة')
    if (settings.compatLocked)
      throw new HttpError(403, 'التوافقات مقفلة من المالك')
    const q = (url.searchParams.get('q') || '').trim()
    const brand = (url.searchParams.get('brand') || '').trim()
    const type = (url.searchParams.get('type') || '').trim().toUpperCase()
    /*
     * التنزيل المسبق يقرأ كل صفوف شركة/نوع على دفعات. يُحسب بحثًا واحدًا في
     * الساعة لكل (مستخدم، شركة، نوع) كي لا تستهلك الدفعات حصة اليوم.
     */
    const bulk = url.searchParams.get('bulk') === '1' && !!brand && !!type
    const limit = Math.min(
      bulk ? 2000 : 100,
      Math.max(1, Number(url.searchParams.get('limit') || (bulk ? 2000 : 100))),
    )
    const offset = Math.max(0, Number(url.searchParams.get('offset') || 0))

    await rateLimit(env, `compat:${did}`, bulk ? 60 : 20, 60)
    await rateLimit(env, `ipc:${ip}`, bulk ? 120 : 40, 60)
    await guardHourly(env, did, ip, 'compat')
    if (bulk) {
      const bulkKey = `compatbulk:${did}:${brand}:${type}`
      const seen = await env.STORY_QUOTA.get(bulkKey)
      if (!seen) {
        await consumeQuota(
          env,
          did,
          'compat_searches',
          settings.compatPerDay,
          HARD_COMPAT_DAY,
          settings.ownerDids.includes(did),
        )
        await env.STORY_QUOTA.put(bulkKey, '1', {expirationTtl: 3600})
      }
    } else {
      await consumeQuota(
        env,
        did,
        'compat_searches',
        settings.compatPerDay,
        HARD_COMPAT_DAY,
        settings.ownerDids.includes(did),
      )
    }

    const {results} = await env.STORY_DB.prepare(
      'SELECT id,brand,brand_file,component_type,models,sub FROM story_compat WHERE 1=1' +
        (brand ? ' AND (brand_file=? OR brand=?)' : '') +
        ' ORDER BY id',
    )
      .bind(...(brand ? [brand, brand] : []))
      .all<CompatRow>()

    // طبقة المالك تُطبَّق قبل فلترة النوع والبحث: المالك قد يغيّر النوع أو
    // النصوص، والبحث يجب أن يرى المحتوى المعدَّل لا الأصل.
    // البحث دائمًا مقصور على شركة واحدة، فلا نقرأ الطبقة كلها في كل طلب.
    const editsAll = brand
      ? new Map([[brand, await compatEditsFor(env, brand)]])
      : await compatEditsAll(env)
    const rows: CompatRow[] = []
    for (const r of results || []) {
      // تعديلات المالك مفتاحها ما أرسله العميل (اسم الملف بلا امتداد)، وقد
      // يختلف عن brand_file في الصفّ الأصلي؛ نجرّب الاثنين.
      const e =
        editsAll.get(r.brand_file)?.get(String(r.id)) ??
        (brand ? editsAll.get(brand)?.get(String(r.id)) : undefined)
      if (!e) {
        rows.push(r)
      } else if (!e.deleted) {
        rows.push(
          mergeCompatRows([r], new Map([[String(r.id), e]]), r.brand_file)[0],
        )
      }
    }
    for (const [brandFile, edits] of editsAll) {
      if (brand && brandFile !== brand) continue
      rows.push(...mergeCompatRows([], edits, brandFile))
    }

    let filtered = type
      ? rows.filter(r => String(r.component_type || '').toUpperCase() === type)
      : rows
    if (q) filtered = scoreCompatRows(filtered, q)

    const out = filtered.slice(offset, offset + limit).map(r => ({
      id: String(r.id),
      brand: r.brand,
      type: r.component_type,
      sub: r.sub || '',
      models: visibleModels(parseModels(r.models)).slice(0, bulk ? 40 : 12),
    }))
    return json({
      ok: true,
      total: filtered.length,
      offset,
      limit,
      query: q,
      results: out,
    })
  }

  if (path === '/v1/schem-brands') {
    const {did, settings} = await requireActive(req, env)
    await rateLimit(env, `ipb2:${ip}`, 40, 60)
    await guardHourly(env, did, ip, 'list')
    if (await isScreensBlocked(env, did))
      throw new HttpError(403, 'تم حظر حسابك من هذه الشاشة')
    if (settings.schematicsLocked)
      throw new HttpError(403, 'المخططات مقفلة من المالك')
    const {results} = await env.STORY_DB.prepare(
      "SELECT substr(key,1,instr(key,'/')-1) AS key, COUNT(*) AS n FROM story_schem_index WHERE instr(key,'/')>0 GROUP BY 1 ORDER BY n DESC",
    ).all<{key: string; n: number}>()
    return json({ok: true, brands: results || []})
  }

  if (path === '/v1/schematics') {
    const {did, settings} = await requireActive(req, env)
    if (await isScreensBlocked(env, did))
      throw new HttpError(403, 'تم حظر حسابك من هذه الشاشة')
    if (settings.schematicsLocked)
      throw new HttpError(403, 'المخططات مقفلة من المالك')
    const q = (url.searchParams.get('q') || '').trim()
    const brand = (url.searchParams.get('brand') || '').trim()
    if (!q && !brand) throw new HttpError(400, 'اكتب حرفين على الأقل للبحث')
    if (q && q.length < 2)
      throw new HttpError(400, 'اكتب حرفين على الأقل للبحث')
    await rateLimit(env, `schem:${did}`, 20, 60)
    await rateLimit(env, `ips:${ip}`, 40, 60)
    await guardHourly(env, did, ip, 'list')
    const limit = Math.min(
      1000,
      Math.max(1, Number(url.searchParams.get('limit') || 500)),
    )
    const offset = Math.max(0, Number(url.searchParams.get('offset') || 0))
    const where: string[] = []
    const binds: string[] = []
    if (brand) {
      where.push('key LIKE ?')
      binds.push(`${brand.replace(/[%_]/g, '')}/%`)
    }
    if (q) {
      where.push('lower(key) LIKE lower(?)')
      binds.push(`%${q.replace(/[%_]/g, '')}%`)
    }
    const whereSql = where.length ? ` WHERE ${where.join(' AND ')}` : ''
    const {results} = await env.STORY_DB.prepare(
      `SELECT key AS id, size FROM story_schem_index${whereSql} ORDER BY key LIMIT ${limit} OFFSET ${offset}`,
    )
      .bind(...binds)
      .all<{id: string; size: number}>()
    const totalRow = await env.STORY_DB.prepare(
      `SELECT COUNT(*) n FROM story_schem_index${whereSql}`,
    )
      .bind(...binds)
      .first<{n: number}>()
    return json({
      ok: true,
      total: Number(totalRow?.n || 0),
      files: results || [],
    })
  }

  if (path.startsWith('/v1/f/')) {
    const token = path.slice('/v1/f/'.length)
    if (!token || !/^[a-f0-9]{32}$/.test(token))
      throw new HttpError(400, 'رمز غير صالح')
    const raw = await env.STORY_QUOTA.get(`filetok:${token}`)
    if (!raw) throw new HttpError(401, 'الرابط منتهٍ أو مستخدم')
    let info: FileTok | null = null
    try {
      info = JSON.parse(raw) as FileTok
    } catch {
      info = null
    }
    if (!info || info.exp < Date.now()) throw new HttpError(401, 'الرابط منتهٍ')
    await assertNotBanned(env, 'did', info.did)
    const uah = await hmacHex(
      env,
      'ua:' + (req.headers.get('user-agent') || '').slice(0, 160),
    )
    if (info.uah && info.uah !== uah) {
      const n = await hourBump(env, `uam:${info.did}`)
      if (n > 30)
        await banTarget(
          env,
          'did',
          info.did,
          3_600_000,
          'استخدام روابط من عملاء متعددين',
        )
    }
    const uses = Number(info.uses || 0) + 1
    if (uses > 2) {
      await env.STORY_QUOTA.delete(`filetok:${token}`)
      throw new HttpError(403, 'تم استهلاك الرابط')
    }
    await env.STORY_QUOTA.put(
      `filetok:${token}`,
      JSON.stringify({...info, uses}),
      {expirationTtl: 120},
    )
    if (info.ip && info.ip !== ip) {
      const n = await hourBump(env, `ipm:${info.did}`)
      if (n > 6)
        await banTarget(
          env,
          'did',
          info.did,
          3_600_000,
          'استخدام الرابط من شبكات متعددة',
        )
    }
    const owner = await userRow(env, info.did)
    if (
      !owner ||
      Number(owner.revoked || 0) === 1 ||
      daysLeft(Number(owner.expires_at || 0)) <= 0
    )
      throw new HttpError(402, 'انتهى الاشتراك')
    const hit = await getSchemObject(env, info.key)
    if (!hit) throw new HttpError(404, 'الملف غير موجود')
    const obj = hit.obj
    return new Response(obj.body, {
      headers: {
        ...CORS,
        'content-type': contentTypeOf(info.key),
        'content-disposition': `inline; filename="schematic.${fileExt(info.key) || 'bin'}"`,
        'cache-control': 'no-store',
      },
    })
  }

  if (path.startsWith('/v1/file/')) {
    const key = decodeURIComponent(path.slice('/v1/file/'.length))
    if (!key || key.includes('..')) throw new HttpError(400, 'مسار غير صالح')
    const tok = url.searchParams.get('tok') || ''
    if (tok) {
      const raw = await env.STORY_QUOTA.get(`filetok:${tok}`)
      if (!raw) throw new HttpError(401, 'الرابط منتهٍ أو مستخدم')
      let info: FileTok | null = null
      try {
        info = JSON.parse(raw) as FileTok
      } catch {
        info = null
      }
      if (!info || info.key !== key || info.exp < Date.now())
        throw new HttpError(401, 'الرابط منتهٍ')
      await assertNotBanned(env, 'did', info.did)
      const uah = await hmacHex(
        env,
        'ua:' + (req.headers.get('user-agent') || '').slice(0, 160),
      )
      if (info.uah && info.uah !== uah) {
        const n = await hourBump(env, `uam:${info.did}`)
        if (n > 30)
          await banTarget(
            env,
            'did',
            info.did,
            3_600_000,
            'استخدام روابط من عملاء متعددين',
          )
      }
      const uses = Number(info.uses || 0) + 1
      if (uses > 2) {
        await env.STORY_QUOTA.delete(`filetok:${tok}`)
        throw new HttpError(403, 'تم استهلاك الرابط')
      }
      await env.STORY_QUOTA.put(
        `filetok:${tok}`,
        JSON.stringify({...info, uses}),
        {expirationTtl: 120},
      )
      if (info.ip && info.ip !== ip) {
        const n = await hourBump(env, `ipm:${info.did}`)
        if (n > 6)
          await banTarget(
            env,
            'did',
            info.did,
            3_600_000,
            'استخدام الرابط من شبكات متعددة',
          )
      }
      const owner = await userRow(env, info.did)
      if (
        !owner ||
        Number(owner.revoked || 0) === 1 ||
        daysLeft(Number(owner.expires_at || 0)) <= 0
      )
        throw new HttpError(402, 'انتهى الاشتراك')
      const hit = await getSchemObject(env, key)
      if (!hit) throw new HttpError(404, 'الملف غير موجود')
      const obj = hit.obj
      return new Response(obj.body, {
        headers: {
          ...CORS,
          'content-type': contentTypeOf(key),
          'content-disposition': `inline; filename="schematic.${fileExt(key) || 'bin'}"`,
          'cache-control': 'no-store',
        },
      })
    }
    // القراءة المباشرة بالمسار أُلغيت: كل تنزيل يمرّ برمز موقّع قصير العمر
    // حتى يُسجَّل ويُربط بالجهاز والشبكة.
    throw new HttpError(401, 'افتح المخطط من التطبيق — الوصول برمز موقّع فقط')
  }

  throw new HttpError(404, 'غير موجود')
}

async function resolveHandle(
  handle: string,
): Promise<{did: string; handle: string} | null> {
  let h = String(handle || '')
    .trim()
    .replace(/^@/, '')
    .toLowerCase()
  if (!h) return null
  if (!h.includes('.')) h = `${h}.bsky.social`
  try {
    const r = await fetch(
      `https://public.api.bsky.app/xrpc/com.atproto.identity.resolveHandle?handle=${encodeURIComponent(h)}`,
      {headers: {accept: 'application/json'}},
    )
    if (!r.ok) return null
    const d = (await r.json()) as {did?: string}
    if (!d?.did) return null
    return {did: d.did, handle: h}
  } catch {
    return null
  }
}

/** يعرض آخر أربعة محارف من معرّف الجهاز فقط، كفاية للتمييز بلا كشف المعرّف. */
function maskDevice(id?: string | null): string {
  return id ? `…${String(id).slice(-4)}` : ''
}

async function findUserByHandle(env: Env, handle: string) {
  const h = String(handle || '')
    .trim()
    .replace(/^@/, '')
    .toLowerCase()
  if (!h) return null
  const row = await env.STORY_DB.prepare(
    'SELECT * FROM story_users WHERE lower(handle)=? LIMIT 1',
  )
    .bind(h)
    .first<UserRow>()
  if (row) return row
  const resolved = await resolveHandle(h)
  if (!resolved) return null
  return (await userRow(env, resolved.did)) || null
}

async function upsertGrant(
  env: Env,
  did: string,
  handle: string,
  days: number,
  plan?: string,
) {
  const now = Date.now()
  const cur = await userRow(env, did)
  const base = Math.max(now, Number(cur?.expires_at || 0))
  const exp = days > 0 ? base + days * DAY : now
  const h = handle || cur?.handle || ''
  await env.STORY_DB.prepare(
    "INSERT INTO story_users (did,handle,plan,expires_at,created_at,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(did) DO UPDATE SET handle=CASE WHEN excluded.handle <> '' THEN excluded.handle ELSE story_users.handle END, plan=excluded.plan, expires_at=excluded.expires_at, updated_at=excluded.updated_at",
  )
    .bind(
      did,
      h,
      plan || (days > 0 ? 'manual' : null),
      exp,
      cur?.created_at || now,
      now,
    )
    .run()
  await env.STORY_DB.prepare('UPDATE story_users SET revoked=0 WHERE did=?')
    .bind(did)
    .run()
  await saveUserSig(env, did)
  await logEvent(env, did, 'grant', JSON.stringify({days, plan: plan || ''}))
  return {did, handle: h, expires_at: exp, days_left: daysLeft(exp)}
}

async function isScreensBlocked(env: Env, did: string): Promise<boolean> {
  if (!did) return false
  const row = await env.STORY_DB.prepare(
    'SELECT screens_blocked FROM story_user_flags WHERE did=?',
  )
    .bind(did)
    .first<{screens_blocked: number}>()
  return Number(row?.screens_blocked || 0) === 1
}

async function handleOwner(
  req: Request,
  env: Env,
  path: string,
  url: URL,
): Promise<Response> {
  const key = req.headers.get('x-owner-key') || ''
  const keyOk = await safeEqual(key, env.STORY_OWNER_KEY || '')
  if (key && !keyOk) {
    // تخمين المفتاح مكلف: خمس محاولات خاطئة لكل عنوان في الدقيقة.
    const ip = req.headers.get('cf-connecting-ip') || '0.0.0.0'
    await rateLimit(env, `ownerkey:${ip}`, 5, 60)
    throw new HttpError(403, 'مفتاح المالك غير صحيح')
  }

  if (path === '/v1/owner/r2probe') {
    if (!keyOk) throw new HttpError(403, 'مفتاح المالك غير صحيح')
    const key = url.searchParams.get('key') || ''
    if (!key) throw new HttpError(400, 'أرسل key')
    const tried: Array<{path: string; ok: boolean}> = []
    for (const p of schemCandidates(key)) {
      const head = await env.STORY_SCHEMATICS.head(p)
      tried.push({path: p, ok: !!head})
    }
    const found = tried.find(t => t.ok)?.path || null
    return json({ok: true, key, found, tried})
  }

  if (path === '/v1/owner/claim' && req.method === 'POST') {
    if (!keyOk) throw new HttpError(403, 'مفتاح المالك غير صحيح')
    const {did, jwt} = authHeaders(req)
    const v = await cachedVerify(env, did, jwt)
    if (!v) throw new HttpError(401, 'جلسة غير صالحة')
    const settings = await getSettings(env)
    if (!settings.ownerDids.includes(did)) {
      settings.ownerDids.push(did)
      await env.STORY_DB.prepare(
        "INSERT OR REPLACE INTO story_settings (id,json) VALUES ('main',?)",
      )
        .bind(JSON.stringify(settings))
        .run()
    }
    return json({ok: true, owner: true, did})
  }

  let owner = keyOk
  if (!owner) {
    const {did, jwt} = authHeaders(req)
    if (did && jwt) {
      const v = await cachedVerify(env, did, jwt)
      if (v) {
        const s = await getSettings(env)
        owner = s.ownerDids.includes(did)
      }
    }
  }
  if (!owner) throw new HttpError(403, 'مفتاح المالك غير صحيح')

  if (path === '/v1/owner/reset-device' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as {did?: string}
    const did = String(body.did || '').trim()
    if (!did.startsWith('did:')) throw new HttpError(400, 'did مطلوب')
    await env.STORY_DB.prepare(
      'UPDATE story_users SET device_id=NULL, device_at=NULL WHERE did=?',
    )
      .bind(did)
      .run()
    await env.STORY_DB.prepare('DELETE FROM story_devices WHERE did=?')
      .bind(did)
      .run()
    await logEvent(env, did, 'device-reset', '{}')
    return json({ok: true, did, device_reset: true})
  }

  if (path === '/v1/owner/ban' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as {
      did?: string
      ip?: string
      hours?: number
      permanent?: boolean
      reason?: string
    }
    const did = String(body.did || '').trim()
    const ip = String(body.ip || '').trim()
    if (!did && !ip) throw new HttpError(400, 'did أو ip مطلوب')
    const ms = body.permanent
      ? 0
      : Math.max(1, Math.floor(Number(body.hours || 24))) * 3_600_000
    const reason = String(body.reason || 'حظر من المالك')
    if (did) await banTarget(env, 'did', did, ms, reason)
    if (ip) await banTarget(env, 'ip', ip, ms, reason)
    return json({
      ok: true,
      did: did || null,
      ip: ip || null,
      until: ms ? Date.now() + ms : 0,
    })
  }

  if (path === '/v1/owner/unban' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as {
      did?: string
      ip?: string
    }
    const did = String(body.did || '').trim()
    const ip = String(body.ip || '').trim()
    if (!did && !ip) throw new HttpError(400, 'did أو ip مطلوب')
    if (did)
      await env.STORY_DB.prepare(
        "DELETE FROM story_bans WHERE kind='did' AND target=?",
      )
        .bind(did)
        .run()
    if (ip)
      await env.STORY_DB.prepare(
        "DELETE FROM story_bans WHERE kind='ip' AND target=?",
      )
        .bind(ip)
        .run()
    await logEvent(env, did, 'unban', JSON.stringify({did, ip}))
    return json({ok: true})
  }

  if (path === '/v1/owner/bans') {
    const {results} = await env.STORY_DB.prepare(
      'SELECT kind,target,reason,until,created_at FROM story_bans ORDER BY created_at DESC LIMIT 200',
    ).all()
    return json({ok: true, bans: results || []})
  }

  if (path === '/v1/owner/audit') {
    const {results} = await env.STORY_DB.prepare(
      'SELECT id,did,kind,payload,hash,created_at FROM story_sub_events ORDER BY id DESC LIMIT ?',
    )
      .bind(
        Math.min(
          200,
          Math.max(1, Number(url.searchParams.get('limit') || 100)),
        ),
      )
      .all()
    return json({ok: true, events: results || []})
  }

  if (path === '/v1/owner/recent') {
    const limit = Math.min(
      50,
      Math.max(1, Number(url.searchParams.get('limit') || 10)),
    )
    const users =
      (
        await env.STORY_DB.prepare(
          'SELECT did,handle,plan,expires_at,created_at,updated_at,revoked,device_id,device_at FROM story_users ORDER BY created_at DESC LIMIT ?',
        )
          .bind(limit)
          .all<{
            did: string
            handle: string
            plan: string | null
            expires_at: number
            created_at: number
            updated_at: number
            revoked: number | null
            device_id: string | null
            device_at: number | null
          }>()
      ).results.map(u => ({
        ...u,
        device_id: undefined,
        device_bound: !!u.device_id,
        device_hint: maskDevice(u.device_id),
      })) || []
    const events =
      (
        await env.STORY_DB.prepare(
          'SELECT e.id,e.did,e.kind,e.payload,e.created_at,u.handle FROM story_sub_events e LEFT JOIN story_users u ON u.did=e.did ORDER BY e.id DESC LIMIT ?',
        )
          .bind(limit)
          .all()
      ).results || []
    return json({ok: true, users, events})
  }

  if (path === '/v1/owner/attacks') {
    const limit = Math.min(
      100,
      Math.max(1, Number(url.searchParams.get('limit') || 20)),
    )
    const events =
      (
        await env.STORY_DB.prepare(
          "SELECT e.id,e.did,e.kind,e.payload,e.created_at,u.handle FROM story_sub_events e LEFT JOIN story_users u ON u.did=e.did WHERE e.kind IN ('tamper','quota-abuse','bad-signature','login-fail') ORDER BY e.id DESC LIMIT ?",
        )
          .bind(limit)
          .all()
      ).results || []
    const bans =
      (
        await env.STORY_DB.prepare(
          'SELECT kind,target,reason,until,created_at FROM story_bans ORDER BY created_at DESC LIMIT ?',
        )
          .bind(limit)
          .all()
      ).results || []
    return json({ok: true, events, bans})
  }

  if (path === '/v1/owner/block-screens' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as {
      did?: string
      blocked?: boolean
    }
    const did = String(body.did || '').trim()
    if (!did.startsWith('did:')) throw new HttpError(400, 'did مطلوب')
    const blocked = !!body.blocked
    await env.STORY_DB.prepare(
      'INSERT INTO story_user_flags (did,screens_blocked,updated_at) VALUES (?,?,?) ON CONFLICT(did) DO UPDATE SET screens_blocked=excluded.screens_blocked, updated_at=excluded.updated_at',
    )
      .bind(did, blocked ? 1 : 0, Date.now())
      .run()
    await logEvent(
      env,
      did,
      blocked ? 'screens-block' : 'screens-unblock',
      '{}',
    )
    return json({ok: true, did, screens_blocked: blocked})
  }

  if (path === '/v1/owner/stats') {
    const now = Date.now()
    const today = new Date().toISOString().slice(0, 10)
    const todayStart = Date.parse(today + 'T00:00:00.000Z')
    const one = async (sql: string, ...binds: Array<string | number>) =>
      Number(
        (
          await env.STORY_DB.prepare(sql)
            .bind(...binds)
            .first<{n: number}>()
        )?.n || 0,
      )
    const stats = {
      installs: await one('SELECT COUNT(*) n FROM story_installs'),
      users: await one('SELECT COUNT(*) n FROM story_users'),
      subscribers: await one(
        'SELECT COUNT(*) n FROM story_users WHERE expires_at > ?',
        now,
      ),
      expired: await one(
        'SELECT COUNT(*) n FROM story_users WHERE expires_at > 0 AND expires_at <= ?',
        now,
      ),
      trial: await one(
        "SELECT COUNT(*) n FROM story_users WHERE plan='trial' AND expires_at > ?",
        now,
      ),
      today_installs: await one(
        'SELECT COUNT(*) n FROM story_installs WHERE created_at >= ?',
        todayStart,
      ),
      today_users: await one(
        'SELECT COUNT(*) n FROM story_users WHERE created_at >= ?',
        todayStart,
      ),
      compat_today: await one(
        'SELECT COALESCE(SUM(compat_searches),0) n FROM story_quota WHERE day=?',
        today,
      ),
      schem_today: await one(
        'SELECT COALESCE(SUM(schem_opens),0) n FROM story_quota WHERE day=?',
        today,
      ),
    }
    return json({ok: true, stats})
  }

  if (path === '/v1/owner/lookup') {
    const q = (url.searchParams.get('handle') || '').trim()
    if (!q) throw new HttpError(400, 'اكتب اسم المستخدم')
    const row = await findUserByHandle(env, q)
    if (row) {
      return json({
        ok: true,
        exists: true,
        did: row.did,
        handle: row.handle,
        plan: row.plan,
        expires_at: row.expires_at,
        days_left: daysLeft(Number(row.expires_at)),
        device_bound: !!row.device_id,
        device_at: Number(row.device_at || 0),
        device_hint: maskDevice(row.device_id),
      })
    }
    const resolved = await resolveHandle(q)
    if (!resolved) throw new HttpError(404, 'لا يوجد حساب بهذا الاسم')
    return json({
      ok: true,
      exists: false,
      did: resolved.did,
      handle: resolved.handle,
      plan: null,
      expires_at: 0,
      days_left: 0,
      device_bound: false,
      device_at: 0,
      device_hint: '',
    })
  }

  if (path === '/v1/owner/grant-handle' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as {
      handle?: string
      days?: number
      plan?: string
    }
    const q = String(body.handle || '').trim()
    if (!q) throw new HttpError(400, 'اسم المستخدم مطلوب')
    const days = Math.max(0, Math.floor(Number(body.days || 0)))
    const row = await findUserByHandle(env, q)
    let did = row?.did || ''
    let handle = row?.handle || q.replace(/^@/, '').toLowerCase()
    if (!did) {
      const resolved = await resolveHandle(handle)
      if (!resolved) throw new HttpError(404, 'لا يوجد حساب بهذا الاسم')
      did = resolved.did
      handle = resolved.handle
    }
    const out = await upsertGrant(env, did, handle, days, body.plan)
    return json({ok: true, ...out})
  }

  if (path === '/v1/owner/revoke-handle' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as {handle?: string}
    const q = String(body.handle || '').trim()
    if (!q) throw new HttpError(400, 'اسم المستخدم مطلوب')
    const row = await findUserByHandle(env, q)
    if (!row) throw new HttpError(404, 'لا يوجد حساب بهذا الاسم')
    const now = Date.now()
    await env.STORY_DB.prepare(
      'UPDATE story_users SET expires_at=?, revoked=1, updated_at=? WHERE did=?',
    )
      .bind(now, now, row.did)
      .run()
    await saveUserSig(env, row.did)
    await logEvent(env, row.did, 'revoke', '{}')
    return json({
      ok: true,
      did: row.did,
      handle: row.handle,
      revoked: true,
      days_left: 0,
    })
  }

  if (path === '/v1/owner/grant-all' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as {
      days?: number
      scope?: string
      dryRun?: boolean
    }
    const days = Math.floor(Number(body.days ?? 0))
    if (!Number.isFinite(days) || days < 1 || days > 365)
      throw new HttpError(400, 'عدد الأيام يجب أن يكون بين 1 و 365')
    const scope =
      body.scope === 'active'
        ? 'active'
        : body.scope === 'expired'
          ? 'expired'
          : 'all'
    const now = Date.now()
    const span = days * DAY
    const where =
      scope === 'active'
        ? 'WHERE expires_at > ? AND COALESCE(revoked,0)=0'
        : scope === 'expired'
          ? 'WHERE expires_at <= ? OR COALESCE(revoked,0)=1'
          : ''
    const filterArgs = scope === 'all' ? [] : [now]

    if (body.dryRun) {
      const n = await env.STORY_DB.prepare(
        `SELECT COUNT(*) AS n FROM story_users ${where}`,
      )
        .bind(...filterArgs)
        .first<{n: number}>()
      return json({
        ok: true,
        dry_run: true,
        days,
        scope,
        affected: Number(n?.n || 0),
      })
    }

    /*
     * الإضافة من الأبعد بين «الآن» و«تاريخ الانتهاء»: من بقي له 10 أيام يصبح
     * 10+المدة، ومن انتهى يبدأ من الآن — فلا يخسر أحد ما تبقّى له.
     *
     * sig يُفرَّغ لا يُحسب: توقيعه HMAC على expires_at، فبقاؤه قديمًا كان
     * سيُقرأ كتلاعب فيُحظر كل مستخدم. الكود الحالي يعيد توليده عند أول طلب
     * (loadUserChecked) فلا حاجة لحساب آلاف التوقيعات هنا.
     */
    const res = await env.STORY_DB.prepare(
      `UPDATE story_users SET expires_at = (CASE WHEN expires_at > ? THEN expires_at ELSE ? END) + ?, revoked = 0, sig = NULL, updated_at = ? ${where}`,
    )
      .bind(now, now, span, now, ...filterArgs)
      .run()
    const affected = Number(res.meta?.changes || 0)
    await logEvent(
      env,
      'owner',
      'grant-all',
      JSON.stringify({days, scope, affected}),
    )
    return json({ok: true, days, scope, affected, at: now})
  }

  if (path === '/v1/owner/grant' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as {
      did?: string
      days?: number
      plan?: string
    }
    const did = String(body.did || '')
    if (!did.startsWith('did:')) throw new HttpError(400, 'did مطلوب')
    const days = Math.max(0, Math.floor(Number(body.days || 0)))
    const out = await upsertGrant(env, did, '', days, body.plan)
    return json({ok: true, ...out})
  }

  if (path === '/v1/owner/revoke' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as {did?: string}
    const did = String(body.did || '')
    if (!did.startsWith('did:')) throw new HttpError(400, 'did مطلوب')
    const now = Date.now()
    await env.STORY_DB.prepare(
      'UPDATE story_users SET expires_at=?, revoked=1, updated_at=? WHERE did=?',
    )
      .bind(now, now, did)
      .run()
    await saveUserSig(env, did)
    await logEvent(env, did, 'revoke', '{}')
    return json({ok: true, did, revoked: true, days_left: 0})
  }

  if (path === '/v1/owner/announcements') {
    if (req.method === 'GET') {
      return json({ok: true, announcements: await listAnnouncements(env)})
    }
    if (req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as Record<
        string,
        unknown
      >
      const ad = await createAnnouncement(env, body)
      return json({ok: true, announcement: ad})
    }
    throw new HttpError(405, 'طريقة غير مدعومة')
  }

  const adDelete = /^\/v1\/owner\/announcements\/([A-Za-z0-9_-]{1,64})$/.exec(
    path,
  )
  if (adDelete && req.method === 'DELETE') {
    await deleteAnnouncement(env, adDelete[1])
    return json({ok: true})
  }

  if (path === '/v1/owner/compat/list') {
    const brand = (url.searchParams.get('brand') || '').trim().slice(0, 80)
    if (!brand) throw new HttpError(400, 'brand مطلوب')
    const q = (url.searchParams.get('q') || '').trim().slice(0, 48)
    const type = (url.searchParams.get('type') || '')
      .trim()
      .toUpperCase()
      .slice(0, 24)
    const {results} = await env.STORY_DB.prepare(
      'SELECT id,brand,brand_file,component_type,models,sub FROM story_compat WHERE brand_file=? OR brand=?',
    )
      .bind(brand, brand)
      .all<CompatRow>()
    const edits = await compatEditsFor(env, brand)
    let rows = mergeCompatRows(results || [], edits, brand)
    if (type) {
      rows = rows.filter(
        r => String(r.component_type || '').toUpperCase() === type,
      )
    }
    if (q) rows = scoreCompatRows(rows, q)
    const records = rows.slice(0, 500).map(r => {
      const e = edits.get(String(r.id))
      return {
        id: String(r.id),
        brand: r.brand,
        type: r.component_type,
        sub: r.sub || '',
        models: visibleModels(parseModels(r.models)),
        edited: e?.kind === 'patch' && !e.deleted,
        created: e?.kind === 'new' && !e.deleted,
      }
    })
    return json({
      ok: true,
      brand,
      total: rows.length,
      records,
      types: await compatTypes(env),
    })
  }

  if (path === '/v1/owner/compat/edit' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const op = String(body.op || '').trim()
    const brand = String(body.brand || '')
      .trim()
      .slice(0, 80)
    if (!brand) throw new HttpError(400, 'brand مطلوب')
    const ownerDid = authHeaders(req).did || 'owner'
    const now = new Date().toISOString()

    await ensureCompatEdits(env)

    const put = async (
      docKey: string,
      kind: string,
      data: Record<string, unknown>,
      deleted: boolean,
    ) => {
      await env.STORY_DB.prepare(
        `INSERT INTO story_compat_edits (id,doc_key,brand_file,kind,data,deleted,updated_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7)
         ON CONFLICT(id) DO UPDATE SET
           data=?5, deleted=?6, updated_at=?7, brand_file=?3, kind=?4`,
      )
        .bind(
          `ce_${docKey}_${kind}`,
          docKey,
          brand,
          kind,
          JSON.stringify(data),
          deleted ? 1 : 0,
          now,
        )
        .run()
    }

    if (op === 'add') {
      const rows = Array.isArray(body.rows) ? body.rows : []
      if (!rows.length) throw new HttpError(400, 'rows مطلوبة')
      if (rows.length > 50) throw new HttpError(400, 'الحد 50 صفاً في المرة')
      const made: string[] = []
      for (const raw of rows) {
        const r = (raw || {}) as Record<string, unknown>
        const models = sanitizeModels(
          Array.isArray(r.compatibleModels)
            ? (r.compatibleModels as string[])
            : splitModelLines(r.compatibleModels),
        )
        if (!models.length) throw new HttpError(400, 'لا موديلات في أحد الصفوف')
        const kind = await assertCompatType(env, r.componentType)
        const sub = String(r.subCategory || '')
          .trim()
          .slice(0, COMPAT_MAX_SUB_LEN)
        const id = `new_${Math.random().toString(36).slice(2, 10)}${Date.now()
          .toString(36)
          .slice(-4)}`
        await put(
          id,
          'new',
          {
            compatibleModels: models,
            componentType: kind,
            subCategory: {name: sub || kind},
            note: String(r.note || '')
              .trim()
              .slice(0, COMPAT_MAX_NOTE_LEN),
          },
          false,
        )
        made.push(id)
      }
      await logEvent(
        env,
        ownerDid,
        'owner-compat-add',
        `brand=${brand} n=${made.length}`,
      )
      return json({ok: true, ids: made})
    }

    if (op === 'patch') {
      const id = String(body.id || '').trim()
      const fields = body.fields
      if (
        !id ||
        !fields ||
        typeof fields !== 'object' ||
        Array.isArray(fields)
      ) {
        throw new HttpError(400, 'id و fields مطلوبان')
      }
      const prev = await env.STORY_DB.prepare(
        'SELECT data,kind FROM story_compat_edits WHERE doc_key=? AND brand_file=?',
      )
        .bind(id, brand)
        .first<{data: string; kind: string}>()
      const original =
        prev?.kind === 'new'
          ? null
          : await env.STORY_DB.prepare(
              'SELECT id,brand,brand_file,component_type,models,sub FROM story_compat WHERE id=? AND (brand_file=? OR brand=?)',
            )
              .bind(id, brand, brand)
              .first<CompatRow>()
      if (!original && prev?.kind !== 'new') {
        throw new HttpError(404, 'صف التوافق غير موجود في هذه الشركة')
      }
      // كل حقل يُفلتَر باسمه: لا يُقبل مفتاح لم نختره ولا قيمة بلا حدّ.
      const safe: Record<string, unknown> = {}
      for (const key of Object.keys(fields as Record<string, unknown>)) {
        const v = (fields as Record<string, unknown>)[key]
        if (key === 'compatibleModels') {
          const list = sanitizeModels(
            Array.isArray(v) ? (v as string[]) : splitModelLines(v),
          )
          if (!list.length)
            throw new HttpError(400, 'لا موديلات صالحة في الصفّ')
          safe.compatibleModels = list
        } else if (key === 'componentType') {
          safe.componentType = await assertCompatType(env, v)
        } else if (key === 'subCategory') {
          safe.subCategory = {
            name: String((v as {name?: string})?.name ?? '')
              .trim()
              .slice(0, COMPAT_MAX_SUB_LEN),
          }
        } else if (key === 'note') {
          safe.note = String(v ?? '')
            .trim()
            .slice(0, COMPAT_MAX_NOTE_LEN)
        }
      }
      const merged = {...(prev ? parseEditData(prev.data) : {}), ...safe}
      // صفّ أنشأه المالك يبقى `new` كي يُحذف فعلياً بدل علامة على مصدر لا وجود له.
      const kind = prev?.kind === 'new' ? 'new' : 'patch'
      await put(id, kind, merged, false)
      await logEvent(
        env,
        ownerDid,
        'owner-compat-patch',
        `id=${id} brand=${brand}`,
      )
      const base: CompatRow = original || {
        id,
        brand,
        brand_file: brand,
        component_type: '',
        models: '[]',
        sub: '',
      }
      const record = mergeCompatRows(
        [base],
        new Map([[id, {data: merged, kind, deleted: false}]]),
        brand,
      )[0]
      return json({
        ok: true,
        id,
        kind,
        record: {
          id: String(record.id),
          brand: record.brand,
          type: record.component_type,
          sub: record.sub || '',
          models: visibleModels(parseModels(record.models)),
        },
      })
    }

    if (op === 'delete') {
      const id = String(body.id || '').trim()
      if (!id) throw new HttpError(400, 'id مطلوب')
      const prev = await env.STORY_DB.prepare(
        'SELECT data,kind FROM story_compat_edits WHERE doc_key=? AND brand_file=?',
      )
        .bind(id, brand)
        .first<{data: string; kind: string}>()
      if (prev?.kind === 'new') {
        await env.STORY_DB.prepare(
          'DELETE FROM story_compat_edits WHERE doc_key=? AND brand_file=?',
        )
          .bind(id, brand)
          .run()
      } else {
        const original = await env.STORY_DB.prepare(
          'SELECT id FROM story_compat WHERE id=? AND (brand_file=? OR brand=?)',
        )
          .bind(id, brand, brand)
          .first()
        if (!original)
          throw new HttpError(404, 'صف التوافق غير موجود في هذه الشركة')
        // الحذف لا يمسح الطبقة: يُعلَّم فوق محتواها ليبقى قابلاً للاسترجاع.
        await put(id, 'patch', prev ? parseEditData(prev.data) : {}, true)
      }
      await logEvent(
        env,
        ownerDid,
        'owner-compat-delete',
        `id=${id} brand=${brand}`,
      )
      return json({ok: true, id})
    }

    if (op === 'restore') {
      const id = String(body.id || '').trim()
      if (!id) throw new HttpError(400, 'id مطلوب')
      const prev = await env.STORY_DB.prepare(
        'SELECT data,kind FROM story_compat_edits WHERE doc_key=? AND brand_file=?',
      )
        .bind(id, brand)
        .first<{data: string; kind: string}>()
      if (!prev) throw new HttpError(404, 'لا تعديل لهذا الصف')
      await put(id, prev.kind, parseEditData(prev.data), false)
      await logEvent(
        env,
        ownerDid,
        'owner-compat-restore',
        `id=${id} brand=${brand}`,
      )
      return json({ok: true, id})
    }

    if (op === 'addType') {
      const name = String(body.name || '')
        .trim()
        .toUpperCase()
        .slice(0, 24)
      if (!name) throw new HttpError(400, 'اسم النوع مطلوب')
      await put(`type_${name}`, 'cat', {name}, false)
      await logEvent(
        env,
        ownerDid,
        'owner-compat-addtype',
        `type=${name} brand=${brand}`,
      )
      return json({ok: true, name})
    }

    throw new HttpError(400, 'عملية غير معروفة')
  }

  if (path === '/v1/public/settings') {
    const settings = await getSettings(env)
    return json({ok: true, supportUrl: settings.supportUrl})
  }

  if (path === '/v1/owner/settings') {
    if (req.method === 'GET')
      return json({ok: true, settings: await getSettings(env)})
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>
    const cur = await getSettings(env)
    const next: Settings = {
      compatPerDay: Math.max(
        0,
        Math.floor(Number(body.compatPerDay ?? cur.compatPerDay) || 0),
      ),
      schemPerDay: Math.max(
        0,
        Math.floor(Number(body.schemPerDay ?? cur.schemPerDay) || 0),
      ),
      trialDays: Math.min(
        365,
        Math.max(0, Math.floor(Number(body.trialDays ?? cur.trialDays) || 0)),
      ),
      compatLocked:
        body.compatLocked === undefined
          ? cur.compatLocked
          : !!body.compatLocked,
      schematicsLocked:
        body.schematicsLocked === undefined
          ? cur.schematicsLocked
          : !!body.schematicsLocked,
      freeAccess:
        body.freeAccess === undefined ? cur.freeAccess : !!body.freeAccess,
      ownerDids: Array.isArray(body.ownerDids)
        ? (body.ownerDids as unknown[])
            .map(String)
            .filter(d => d.startsWith('did:'))
        : cur.ownerDids,
      supportUrl:
        typeof body.supportUrl === 'string'
          ? body.supportUrl.trim().slice(0, 500)
          : cur.supportUrl,
      blockedVersions: Array.isArray(body.blockedVersions)
        ? Array.from(
            new Set(
              (body.blockedVersions as unknown[])
                .map(v => String(v).trim().slice(0, 40))
                .filter(Boolean),
            ),
          )
        : cur.blockedVersions,
    }
    await env.STORY_DB.prepare(
      "INSERT OR REPLACE INTO story_settings (id,json) VALUES ('main',?)",
    )
      .bind(JSON.stringify(next))
      .run()
    await logEvent(env, '', 'settings', JSON.stringify(next))
    return json({ok: true, settings: next})
  }

  throw new HttpError(404, 'غير موجود')
}
