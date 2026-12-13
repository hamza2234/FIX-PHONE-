import {type Client} from '@atproto/lex'

import {
  capPerAuthor,
  getPool,
  type PostView,
  rotate,
} from '#/features/phonex/app-feed'
import {type app} from '#/lexicons'
import {type FeedAPI, type FeedAPIResponse} from './types'

/** حدّ مقاطع الحساب في الصفحة؛ الزائد يُؤجَّل ولا يُحذف. */
const PER_AUTHOR = 2

/** مقاطع صاحب الجهاز تظهر أكثر. */
const OWN_PER_AUTHOR = 10

/** بادئة المؤشر. */
const INNER = 'r:'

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

/**
 * الريلز: مقاطع مستخدمي التطبيق المسجّلين وحدهم، من الأحدث إلى الأقدم.
 *
 * لا تدخل فيها مقاطع من الشبكة العامة. عند سحب التحديث تُجلب القائمة من جديد:
 * إن نُشر مقطع أحدث ظهر في المقدمة، وإلا تغيّر الترتيب فقط.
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
    const pool = await getPool(this.client, this.viewerDid)
    const post = pool.find(p => hasVideo(p))
    if (post) return {post}
    throw new Error('No reels')
  }

  private async reload(signal?: AbortSignal) {
    const pool = await getPool(this.client, this.viewerDid, {
      fresh: true,
      signal,
    }).catch(() => [])
    const videos = pool.filter(p => hasVideo(p))
    const top = videos[0]?.uri ?? ''
    const ordered =
      top && top === this.lastTop ? rotate(videos, ++this.round * 15) : videos
    if (top) this.lastTop = top
    this.order = capPerAuthor(
      ordered,
      PER_AUTHOR,
      this.viewerDid,
      OWN_PER_AUTHOR,
    )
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
