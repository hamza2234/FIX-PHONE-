import {type Client} from '@atproto/lex'

import {app} from '#/lexicons'
import {BASE} from './api'
import {PHONEX_USER_DIDS, PHONEX_USERS_LIST} from './app-users'

type PostView = app.bsky.feed.defs.PostView

/** الطلبات المتوازية في المرة الواحدة، كي لا نصطدم بحدود Bluesky. */
const BATCH = 4

function chunks<T>(arr: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size))
  return out
}

function isOwnPost(item: app.bsky.feed.defs.FeedViewPost, did: string) {
  // نستبعد إعادة النشر: نريد منشورات الحساب نفسه.
  return !item.reason && item.post.author.did === did
}

async function loadList(
  client: Client,
  list: string,
  limit: number,
  signal?: AbortSignal,
): Promise<PostView[]> {
  const res = await client.call(
    app.bsky.feed.getListFeed,
    {list, limit: Math.min(limit, 100)} as never,
    {signal},
  )
  return (res.feed ?? []).map(item => item.post)
}

async function loadAuthors(
  client: Client,
  dids: string[],
  perUser: number,
  signal?: AbortSignal,
): Promise<PostView[]> {
  const out: PostView[] = []
  for (const batch of chunks(dids, BATCH)) {
    const results = await Promise.all(
      batch.map(async did => {
        try {
          const res = await client.call(
            app.bsky.feed.getAuthorFeed,
            {actor: did, limit: perUser, filter: 'posts_with_replies'} as never,
            {signal},
          )
          return (res.feed ?? [])
            .filter(item => isOwnPost(item, did))
            .map(item => item.post)
        } catch (err) {
          if (signal?.aborted) throw err
          return []
        }
      }),
    )
    for (const posts of results) out.push(...posts)
  }
  return out
}

/**
 * منشورات مستخدمي التطبيق من Bluesky مباشرة: قائمة عامة إن ضُبطت، وإلا قراءة
 * حسابات `PHONEX_USER_DIDS`. لا خادم وسيط في المسار.
 */
export async function loadCommunityPosts(
  client: Client,
  signal?: AbortSignal,
  {perUser = 5, maxUsers = 12}: {perUser?: number; maxUsers?: number} = {},
): Promise<PostView[]> {
  const dids = PHONEX_USER_DIDS.slice(0, maxUsers)
  if (PHONEX_USERS_LIST) {
    return loadList(
      client,
      PHONEX_USERS_LIST,
      perUser * Math.max(1, dids.length),
      signal,
    )
  }
  return loadAuthors(client, dids, perUser, signal)
}

/**
 * خادم Story قد يكون محجوبًا أو بطيئًا؛ الطلب لا ينتظر أكثر من حدّه، فيظهر
 * محتوى Bluesky المباشر بدل شاشة تحميل لا تنتهي.
 */
const COMMUNITY_TIMEOUT_MS = 6000

function withTimeout(
  signal: AbortSignal | undefined,
  ms: number,
): AbortSignal {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ms)
  const done = () => {
    clearTimeout(timer)
    controller.abort()
  }
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener('abort', done, {once: true})
  }
  controller.signal.addEventListener(
    'abort',
    () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', done)
    },
    {once: true},
  )
  return controller.signal
}

/**
 * منشورات مستخدمي التطبيق المسجّلين فقط، من خادم Story: الخادم يعرف كل حساب
 * سجّل في التطبيق، فيعيد منشوراتهم مرتبة من الأحدث بلا محتوى عام.
 */
export async function loadAppUsersFeed(
  viewerDid: string | undefined,
  {fresh = false, signal}: {fresh?: boolean; signal?: AbortSignal} = {},
): Promise<PostView[]> {
  const params = new URLSearchParams({fresh: fresh ? '1' : '0'})
  if (viewerDid) params.set('did', viewerDid)
  const res = await fetch(`${BASE}/v1/community/feed?${params.toString()}`, {
    signal: withTimeout(signal, COMMUNITY_TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`community feed ${res.status}`)
  const data = (await res.json()) as {posts?: PostView[]}
  return (data.posts ?? []).filter(post => typeof post?.uri === 'string')
}
