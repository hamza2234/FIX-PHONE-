import {type Client} from '@atproto/lex'

import {app} from '#/lexicons'
import {loadAppUsersFeed, loadCommunityPosts} from './community'

export type PostView = app.bsky.feed.defs.PostView

/**
 * الوسم المخفي الوحيد الذي يُدخل محتوى مستخدمي التطبيق إلى فور يو والريلز.
 * أي منشور من مستخدم مسجّل بلا هذا الوسم لا يظهر.
 */
export const APP_TAG = 'هاتف'

/**
 * وسوم الشبكة المسموحة، تُستخدم فقط بعد نفاد محتوى مستخدمي التطبيق حتى لا
 * تنتهي الخلاصة. كل ما عداها ممنوع، وهي وحدها مصدر المحتوى الخارجي.
 */
export const NETWORK_TAGS = [
  'صيانة_هواتف',
  'إصلاح_هواتف',
  'اصلاح_هواتف',
  'تصليح_هواتف',
  'PhoneRepair',
  'MobileRepair',
  'PhoneMaintenance',
  'Phone_Repair',
]

/** حجم مخزون كل مرحلة. */
export const POOL_MAX = 200

/** صلاحية المخزون قبل إعادة بنائه. */
const POOL_TTL_MS = 60_000

/** عدد منشورات كل حساب في البناء الواحد. */
const PER_USER = 40

/** أقصى عدد حسابات تُقرأ. */
const MAX_USERS = 12

/** حدّ ظهور الحساب في مقاطع الشبكة، كي لا يحتكر حساب واحد الخلاصة. */
const NETWORK_PER_AUTHOR = 3

export interface FeedPool {
  /** منشورات مستخدمي التطبيق الحاملة #هاتف — تظهر أولًا دائمًا. */
  app: PostView[]
  /** محتوى الشبكة بوسوم الإصلاح/الصيانة — بعد نفاد الأولى. */
  network: PostView[]
}

let turn = 0
let cache: {at: number; key: string; pool: FeedPool} | null = null

function postText(post: PostView): string {
  const rec = post.record as {text?: string} | undefined
  return typeof rec?.text === 'string' ? rec.text : ''
}

/** البحث يعيد وقت الفهرسة، فنعيد إليه وقت النشر الحقيقي. */
function realTime(post: PostView): PostView {
  const rec = post.record as {createdAt?: string} | undefined
  if (rec?.createdAt) post.indexedAt = rec.createdAt as typeof post.indexedAt
  return post
}

function postTime(post: PostView): number {
  const rec = post.record as {createdAt?: string} | undefined
  const at = Date.parse(rec?.createdAt || '')
  return Number.isFinite(at) ? at : Date.parse(post.indexedAt || '') || 0
}

/** الردود ليست منشورات خلاصة، مكانها شاشة التعليقات. */
export function isOriginal(post: PostView): boolean {
  const rec = post.record as {reply?: unknown} | undefined
  return !rec?.reply
}

function hasTag(post: PostView, tag: string): boolean {
  const text = postText(post)
  if (!text) return false
  const needle = `#${tag}`
  let from = 0
  for (;;) {
    const i = text.indexOf(needle, from)
    if (i === -1) return false
    const after = text[i + needle.length]
    if (!after || !/[\p{L}\p{N}_]/u.test(after)) return true
    from = i + needle.length
  }
}

/** هل يحمل المنشور الوسم المخفي لمستخدمي التطبيق؟ */
export function hasAppTag(post: PostView): boolean {
  return hasTag(post, APP_TAG)
}

/** هل يحمل المنشور أحد وسوم الشبكة المسموحة؟ */
export function hasNetworkTag(post: PostView): boolean {
  return NETWORK_TAGS.some(tag => hasTag(post, tag))
}

/** هل يحمل المنشور مقطع فيديو جاهزًا للتشغيل في الريلز؟ */
export function hasVideo(post: PostView): boolean {
  const embed = post.embed as
    {$type?: string; media?: {$type?: string}} | undefined
  if (embed?.$type === 'app.bsky.embed.video#view') return true
  if (embed?.$type === 'app.bsky.embed.recordWithMedia#view') {
    return !!embed.media?.$type?.startsWith('app.bsky.embed.video')
  }
  return false
}

async function loadOwnPosts(
  client: Client,
  viewerDid: string,
  signal?: AbortSignal,
): Promise<PostView[]> {
  const res = await client.call(
    app.bsky.feed.getAuthorFeed,
    {actor: viewerDid, limit: 50, filter: 'posts_with_replies'} as never,
    {signal},
  )
  return (res.feed ?? [])
    .filter(item => !item.reason && item.post.author.did === viewerDid)
    .map(item => item.post)
}

async function searchTag(
  client: Client,
  tag: string,
  limit: number,
  signal?: AbortSignal,
): Promise<PostView[]> {
  const res = await client.call(
    app.bsky.feed.searchPostsV2,
    {query: tag, limit, sort: 'recent'} as never,
    {signal},
  )
  return res.posts ?? []
}

function dedupe(posts: PostView[]): PostView[] {
  const seen = new Set<string>()
  const out: PostView[] = []
  for (const post of posts) {
    if (!post?.uri || seen.has(post.uri)) continue
    seen.add(post.uri)
    out.push(post)
  }
  return out
}

/** مصدر بطيء أو محجوب لا يجوز أن يعلّق الخلاصة كلها. */
const SOURCE_TIMEOUT_MS = 8000

function settleWithTimeout<T>(
  promise: Promise<T>,
  fallback: T,
  ms = SOURCE_TIMEOUT_MS,
): Promise<T> {
  return new Promise(resolve => {
    const timer = setTimeout(() => resolve(fallback), ms)
    promise.then(
      value => {
        clearTimeout(timer)
        resolve(value)
      },
      () => {
        clearTimeout(timer)
        resolve(fallback)
      },
    )
  })
}

function newestFirst(posts: PostView[]): PostView[] {
  return posts.sort((a, b) => postTime(b) - postTime(a))
}

function capAuthors(posts: PostView[], cap: number): PostView[] {
  const counts = new Map<string, number>()
  const kept: PostView[] = []
  const rest: PostView[] = []
  for (const post of posts) {
    const did = post.author.did
    const n = counts.get(did) ?? 0
    if (n < cap) {
      counts.set(did, n + 1)
      kept.push(post)
    } else {
      rest.push(post)
    }
  }
  return kept.concat(rest)
}

/**
 * كل منشور على الشبكة يحمل الوسم المخفي. الوسم نفسه هو علامة مستخدمي
 * التطبيق، فالبحث عنه يلتقط منشوراتهم حتى لو لم يكن حسابهم مسجّلًا في قاعدة
 * البيانات أو مُدرجًا في `PHONEX_USER_DIDS`.
 */
async function searchAppTag(
  client: Client,
  signal?: AbortSignal,
): Promise<PostView[]> {
  const res = await client.call(
    app.bsky.feed.searchPostsV2,
    {
      hashtags: [APP_TAG],
      limit: 100,
      sort: 'recent',
      excludeReplies: true,
    } as never,
    {signal},
  )
  return res.posts ?? []
}

/**
 * منشورات مستخدمي التطبيق: البحث بالوسم المخفي، ثم الخادم، ثم صاحب الجهاز،
 * ثم قائمة المجتمع. أي مصدر يفشل لا يُسقط البقية.
 */
async function loadAppStage(
  client: Client,
  viewerDid: string | undefined,
  videoOnly: boolean,
  fresh: boolean,
  signal?: AbortSignal,
): Promise<PostView[]> {
  const [tagged, server, own, community] = await Promise.all([
    settleWithTimeout(searchAppTag(client, signal), []),
    settleWithTimeout(loadAppUsersFeed(viewerDid, {fresh, signal}), []),
    viewerDid
      ? settleWithTimeout(loadOwnPosts(client, viewerDid, signal), [])
      : [],
    settleWithTimeout(
      loadCommunityPosts(client, signal, {
        perUser: PER_USER,
        maxUsers: MAX_USERS,
      }),
      [],
    ),
  ])
  const filtered = dedupe(
    [...tagged, ...server, ...own, ...community].map(realTime),
  ).filter(
    post =>
      hasAppTag(post) && isOriginal(post) && (!videoOnly || hasVideo(post)),
  )
  return newestFirst(filtered).slice(0, POOL_MAX)
}

/** محتوى الشبكة بوسوم الإصلاح/الصيانة فقط. */
async function loadNetworkStage(
  client: Client,
  limit: number,
  videoOnly: boolean,
  signal?: AbortSignal,
): Promise<PostView[]> {
  const perTag = Math.max(10, Math.ceil(limit / NETWORK_TAGS.length))
  const settled = await Promise.allSettled(
    NETWORK_TAGS.map(tag =>
      settleWithTimeout(searchTag(client, tag, perTag, signal), []),
    ),
  )
  const posts: PostView[] = []
  for (const result of settled) {
    if (result.status !== 'fulfilled') continue
    for (const post of result.value) {
      if (!hasNetworkTag(post) || !isOriginal(post)) continue
      if (videoOnly && !hasVideo(post)) continue
      posts.push(post)
    }
  }
  return capAuthors(
    newestFirst(dedupe(posts.map(realTime))),
    NETWORK_PER_AUTHOR,
  ).slice(0, POOL_MAX)
}

/**
 * مخزون الخلاصة على مرحلتين:
 * 1) مستخدمو التطبيق الحاملون `#هاتف` — دائمًا في المقدمة.
 * 2) الشبكة بوسوم الإصلاح/الصيانة — تُضاف بعدهم فقط، فلا تنتهي الخلاصة.
 *
 * `withNetwork: false` يُسقط المرحلة الثانية تمامًا (فور يو: محتوى التطبيق
 * وحده، بلا أي منشور خارجي).
 */
export async function getPool(
  client: Client,
  viewerDid: string | undefined,
  {
    fresh = false,
    videoOnly = false,
    withNetwork = true,
    signal,
  }: {
    fresh?: boolean
    videoOnly?: boolean
    withNetwork?: boolean
    signal?: AbortSignal
  } = {},
): Promise<FeedPool> {
  const key = `${viewerDid ?? '-'}|${videoOnly ? 'v' : 'a'}|${withNetwork ? 'n' : 's'}`
  if (
    !fresh &&
    cache &&
    cache.key === key &&
    Date.now() - cache.at < POOL_TTL_MS
  ) {
    return cache.pool
  }
  const appPosts = await loadAppStage(
    client,
    viewerDid,
    videoOnly,
    fresh,
    signal,
  )
  const network = withNetwork
    ? await loadNetworkStage(client, POOL_MAX, videoOnly, signal).catch(
        () => [],
      )
    : []
  const appUris = new Set(appPosts.map(post => post.uri))
  const pool: FeedPool = {
    app: appPosts,
    network: network.filter(post => !appUris.has(post.uri)),
  }
  cache = {at: Date.now(), key, pool}
  return pool
}

/** رقم السحب الحالي: يزيد مع كل بناء جديد للخلاصة، فيغيّر نقطة البداية. */
export function nextTurn(): number {
  return ++turn
}

/**
 * ترتيب الصفحة الأولى يبدأ من موضع مختلف في كل سحب، فحتى لو لم يُنشر شيء
 * جديد تتغيّر الأماكن، وتبقى القائمة مرتبة من الأحدث للأقدم داخل الدورة.
 */
export function rotate(posts: PostView[], offset: number): PostView[] {
  if (posts.length === 0) return posts
  const start = ((offset % posts.length) + posts.length) % posts.length
  return posts.slice(start).concat(posts.slice(0, start))
}

/**
 * ترتيب الخلاصة النهائي: مقدمة التطبيق، ثم الشبكة. عند سحب التحديث بلا جديد
 * يُدار كل جزء على حدة، فلا يقفز محتوى الشبكة إلى المقدمة أبدًا.
 */
export function composeFeed(
  pool: FeedPool,
  rotateBy: number,
  {
    rotateApp = true,
    rotateNetwork = true,
  }: {
    rotateApp?: boolean
    rotateNetwork?: boolean
  } = {},
): PostView[] {
  const app = rotateApp ? rotate(pool.app, rotateBy * 7) : pool.app
  const network = rotateNetwork
    ? rotate(pool.network, rotateBy * 11)
    : pool.network
  return app.concat(network)
}

/**
 * حدّ ظهور الحساب داخل الصفحة: الزائد لا يُحذف بل يُؤجَّل لنهاية القائمة،
 * فلا يُتجاهل أي منشور من مستخدمي التطبيق.
 */
export function capPerAuthor(
  posts: PostView[],
  cap: number,
  ownDid?: string,
  ownCap = cap,
): PostView[] {
  const counts = new Map<string, number>()
  const first: PostView[] = []
  const rest: PostView[] = []
  for (const post of posts) {
    const did = post.author.did
    const limit = did === ownDid ? ownCap : cap
    const n = counts.get(did) ?? 0
    if (n < limit) {
      counts.set(did, n + 1)
      first.push(post)
    } else {
      rest.push(post)
    }
  }
  return first.concat(rest)
}
