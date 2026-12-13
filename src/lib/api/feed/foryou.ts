import {type Client} from '@atproto/lex'

import {getPool, type PostView, rotate} from '#/features/phonex/app-feed'
import {app} from '#/lexicons'
import {type FeedAPI, type FeedAPIResponse} from './types'

/** بادئة مؤشر الصفحة. */
const INNER = 'f:'

/**
 * «For You»: منشورات مستخدمي التطبيق المسجّلين وحدهم، من الأحدث إلى الأقدم.
 *
 * لا يدخل فيها أي محتوى عام من الشبكة. عند سحب التحديث تُجلب القائمة من جديد:
 * إن ظهر منشور أحدث ظهر في المقدمة، وإن لم يُنشر شيء جديد يُغيَّر الترتيب فقط
 * (نقطة بداية مختلفة في كل سحب) كي لا تبدو الخلاصة جامدة.
 */
export class ForYouFeedAPI implements FeedAPI {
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
    const pool = await getPool(this.client, this.viewerDid)
    if (pool[0]) return {post: pool[0]}
    throw new Error('No posts')
  }

  private async reload(signal?: AbortSignal) {
    const pool = await getPool(this.client, this.viewerDid, {
      fresh: true,
      signal,
    }).catch(() => [])
    const top = pool[0]?.uri ?? ''
    /* نفس المقدمة: لا جديد، فنغيّر الترتيب فقط. */
    this.order =
      top && top === this.lastTop ? rotate(pool, ++this.round * 7) : pool
    if (top) this.lastTop = top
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

    /* نفد المخزون: نعيد الدورة مرتين كي لا تفرغ الخلاصة أثناء التمرير. */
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
