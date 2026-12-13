import {type Client} from '@atproto/lex'

import {
  capPerAuthor,
  type FeedPool,
  getPool,
  nextTurn,
  type PostView,
  rotate,
} from '#/features/phonex/app-feed'
import {type app} from '#/lexicons'
import {type FeedAPI, type FeedAPIResponse} from './types'

/** حدّ ظهور الحساب في الصفحة الواحدة؛ الزائد يُؤجَّل ولا يُحذف. */
const PER_AUTHOR = 4

/** منشورات صاحب الجهاز تظهر أكثر. */
const OWN_PER_AUTHOR = 10

const EMPTY: FeedPool = {app: [], network: []}

/**
 * تغذية «هواتف»: منشورات مستخدمي التطبيق الحاملة `#هاتف` أولًا، ثم محتوى
 * الشبكة بوسوم الإصلاح/الصيانة فقط. كل سحب يبدأ من موضع مختلف.
 */
export class PhoneFeedAPI implements FeedAPI {
  client: Client
  viewerDid?: string
  private turn = nextTurn()
  private order: PostView[] | null = null
  private pos = 0
  private seen = new Set<string>()

  constructor({client, viewerDid}: {client: Client; viewerDid?: string}) {
    this.client = client
    this.viewerDid = viewerDid
  }

  async peekLatest(): Promise<app.bsky.feed.defs.FeedViewPost> {
    const pool = await getPool(this.client, this.viewerDid)
    const post = pool.app[0] ?? pool.network[0]
    if (!post) throw new Error('No posts')
    return {post}
  }

  async fetch({
    cursor,
    limit,
    signal,
  }: {
    cursor: string | undefined
    limit: number
    signal?: AbortSignal
  }): Promise<FeedAPIResponse> {
    if (!this.order) {
      const pool = await getPool(this.client, this.viewerDid, {
        fresh: !cursor,
        signal,
      }).catch(() => EMPTY)
      if (pool.app.length === 0 && pool.network.length === 0) {
        return {feed: []}
      }
      /*
       * الدوران داخل مرحلة التطبيق وحدها: محتوى الشبكة لا يقفز إلى المقدمة
       * أبدًا، مهما تكرر السحب.
       */
      this.order = capPerAuthor(
        rotate(pool.app, this.turn * 7),
        PER_AUTHOR,
        this.viewerDid,
        OWN_PER_AUTHOR,
      ).concat(pool.network)
      if (cursor) this.pos = Number(cursor) || 0
    }

    const feed: app.bsky.feed.defs.FeedViewPost[] = []
    while (this.pos < this.order.length && feed.length < limit) {
      const post = this.order[this.pos++]
      if (this.seen.has(post.uri)) continue
      this.seen.add(post.uri)
      feed.push({post})
    }

    return {
      cursor: this.pos < this.order.length ? String(this.pos) : undefined,
      feed,
    }
  }
}
