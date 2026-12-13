import {type Client} from '@atproto/lex'

import {app} from '#/lexicons'
import {loadAppUsersFeed, loadCommunityPosts} from './community'

export type PostView = app.bsky.feed.defs.PostView

/** حجم مخزون منشورات مستخدمي التطبيق الذي ندور داخله. */
export const POOL_MAX = 120

/** صلاحية المخزون قبل إعادة بنائه. */
const POOL_TTL_MS = 60_000

/** عدد منشورات كل حساب في البناء الواحد. */
const PER_USER = 40

/** أقصى عدد حسابات تُقرأ. */
const MAX_USERS = 12

let turn = 0
let cache: {at: number; posts: PostView[]; viewerDid?: string} | null = null

function postTime(post: PostView): number {
  const rec = post.record as {createdAt?: string} | undefined
  const at = Date.parse(rec?.createdAt || '')
  return Number.isFinite(at) ? at : Date.parse(post.indexedAt || '') || 0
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

function merge(
  viewerDid: string | undefined,
  ...lists: PostView[][]
): PostView[] {
  const seen = new Set<string>()
  const out: PostView[] = []
  for (const post of lists.flat()) {
    if (seen.has(post.uri)) continue
    seen.add(post.uri)
    out.push(post)
  }
  // ترتيب Bluesky: الأحدث أولًا، ثم منشورات صاحب الجهاز تسبق المتساويات.
  out.sort((a, b) => {
    const diff = postTime(b) - postTime(a)
    if (diff !== 0) return diff
    const aOwn = a.author.did === viewerDid ? 1 : 0
    const bOwn = b.author.did === viewerDid ? 1 : 0
    return bOwn - aOwn
  })
  return out.slice(0, POOL_MAX)
}

/**
 * مخزون منشورات مستخدمي التطبيق من Bluesky مباشرة: حساب صاحب الجهاز أولًا
 * ثم بقية الحسابات المعروفة.
 */
export async function getPool(
  client: Client,
  viewerDid: string | undefined,
  {fresh = false, signal}: {fresh?: boolean; signal?: AbortSignal} = {},
): Promise<PostView[]> {
  if (!fresh && cache && Date.now() - cache.at < POOL_TTL_MS) {
    return cache.posts
  }
  const [server, own, community] = await Promise.all([
    loadAppUsersFeed(viewerDid, {fresh, signal}).catch(() => []),
    viewerDid ? loadOwnPosts(client, viewerDid, signal).catch(() => []) : [],
    loadCommunityPosts(client, signal, {
      perUser: PER_USER,
      maxUsers: MAX_USERS,
    }).catch(() => []),
  ])
  const posts = merge(viewerDid, server, own, community)
  cache = {at: Date.now(), posts, viewerDid}
  return posts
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
