import {type Client} from '@atproto/lex'

import {
  capPerAuthor,
  composeFeed,
  type FeedPool,
  getPool,
  hasVideo,
  type PostView,
} from '#/features/phonex/app-feed'
import {type app} from '#/lexicons'
import {type FeedAPI, type FeedAPIResponse} from './types'

export {hasVideo}

/** حدّ مقاطع الحساب في الصفحة؛ الزائد يُؤجَّل ولا يُحذف. */
const PER_AUTHOR = 2

/** مقاطع صاحب الجهاز تظهر أكثر. */
const OWN_PER_AUTHOR = 10

/** بادئة المؤشر. */
const INNER = 'r:'

const EMPTY: FeedPool = {app: [], network: []}

/**
 * الريلز: مقاطع مستخدمي التطبيق الحاملة `#هاتف` وحدها، من الأحدث إلى الأقدم،
 * بلا ردود ولا إعادة نشر.
 *
 * بعد نفاد مقاطع التطبيق تُستكمل من الشبكة بوسوم الإصلاح/الصيانة فقط، فلا
 * تنتهي الريلز. عند سحب التحديث: إن نُشر مقطع أحدث ظهر في المقدمة، وإلا تغيّر
 * الترتيب فقط.
 */
export class ReelsFeedAPI implements FeedAPI {
  client: Client
  viewerDid?: string
  private order: PostView[] = []
  private pos = 0
  private seen = new Set<string>()
  private round = 0
  private lastTop = ''
  private cycles = 0

  constructor({client, viewerDid}: {client: Client; viewerDid?: string}) {
    this.client = client
    this.viewerDid = viewerDid
  }

  async peekLatest(): Promise<app.bsky.feed.defs.FeedViewPost> {
    const pool = await getPool(this.client, this.viewerDid, {videoOnly: true})
    const post = pool.app[0] ?? pool.network[0]
    if (post) return {post}
    throw new Error('No reels')
  }

  private async reload(signal?: AbortSignal) {
    const pool = await getPool(this.client, this.viewerDid, {
      fresh: true,
      videoOnly: true,
      signal,
    }).catch(() => EMPTY)
    const top = pool.app[0]?.uri ?? ''
    const fresh = Boolean(top) && top !== this.lastTop
    if (top) this.lastTop = top
    const ordered = composeFeed(pool, fresh ? 0 : ++this.round, {
      rotateApp: !fresh,
      rotateNetwork: !fresh,
    })
    const appCount = pool.app.length
    /* الحدّ يُطبَّق على كل مرحلة على حدة، فلا تسبق مقاطع الشبكة مقاطع التطبيق. */
    this.order = capPerAuthor(
      ordered.slice(0, appCount),
      PER_AUTHOR,
      this.viewerDid,
      OWN_PER_AUTHOR,
    ).concat(ordered.slice(appCount))
    this.pos = 0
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
    if (!cursor) {
      this.seen.clear()
      this.cycles = 0
      await this.reload(signal)
    }

    const feed: app.bsky.feed.defs.FeedViewPost[] = []
    const push = () => {
      while (feed.length < limit && this.pos < this.order.length) {
        const post = this.order[this.pos++]
        if (!post?.uri || this.seen.has(post.uri)) continue
        this.seen.add(post.uri)
        feed.push({post})
      }
    }
    push()

    /* نفد المخزون: نعيد الدورة مرتين كي لا تنتهي الريلز. */
    if (feed.length === 0 && this.cycles < 2) {
      this.cycles++
      this.seen.clear()
      this.pos = 0
      push()
    }

    const exhausted = feed.length === 0
    return {
      cursor: exhausted ? undefined : INNER + (this.pos + this.cycles * 100000),
      feed,
    }
  }
}
