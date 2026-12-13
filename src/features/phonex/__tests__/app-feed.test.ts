import {type app} from '#/lexicons'
import {
  composeFeed,
  hasAppTag,
  hasNetworkTag,
  isOriginal,
  rotate,
} from '../app-feed'

function post(text: string, extra: Record<string, unknown> = {}) {
  return {
    $type: 'app.bsky.feed.defs#postView',
    uri: `at://did:plc:alice/app.bsky.feed.post/${Math.random()}`,
    cid: 'cid',
    author: {did: 'did:plc:alice', handle: 'alice.test'},
    record: {
      $type: 'app.bsky.feed.post',
      text,
      createdAt: '2026-09-01T00:00:00.000Z',
      ...extra,
    },
    indexedAt: '2026-09-01T00:00:00.000Z',
  } as unknown as app.bsky.feed.defs.PostView
}

describe('hasAppTag', () => {
  it('accepts the hidden app tag', () => {
    expect(hasAppTag(post('شاشة مكسورة #هاتف'))).toBe(true)
    expect(hasAppTag(post('#هاتف'))).toBe(true)
  })

  it('rejects other tags and the bare word', () => {
    expect(hasAppTag(post('#هاتف_جديد'))).toBe(false)
    expect(hasAppTag(post('اشتريت هاتف جديد'))).toBe(false)
    expect(hasAppTag(post(''))).toBe(false)
  })
})

describe('hasNetworkTag', () => {
  it('accepts only the allowed repair and maintenance tags', () => {
    expect(hasNetworkTag(post('مشكلة #صيانة_هواتف'))).toBe(true)
    expect(hasNetworkTag(post('#PhoneRepair tips'))).toBe(true)
    expect(hasNetworkTag(post('#تطبيقات جديدة'))).toBe(false)
    expect(hasNetworkTag(post('#سعر_هاتف'))).toBe(false)
  })
})

describe('isOriginal', () => {
  it('drops replies and keeps original posts', () => {
    expect(isOriginal(post('رد', {reply: {parent: {uri: 'x'}}}))).toBe(false)
    expect(isOriginal(post('منشور'))).toBe(true)
  })
})

describe('composeFeed', () => {
  const appPosts = [post('#هاتف 1'), post('#هاتف 2'), post('#هاتف 3')]
  const network = [post('#صيانة_هواتف 1'), post('#صيانة_هواتف 2')]

  it('keeps app posts before network posts', () => {
    const feed = composeFeed({app: appPosts, network}, 2)
    expect(feed.slice(0, 3).map(p => p.uri)).toEqual(
      expect.arrayContaining(appPosts.map(p => p.uri)),
    )
    expect(feed.slice(3).map(p => p.uri)).toEqual(network.map(p => p.uri))
  })

  it('changes the app order when nothing new arrives', () => {
    const first = composeFeed({app: appPosts, network}, 0)
    const second = composeFeed({app: appPosts, network}, 1)
    expect(first.map(p => p.uri)).not.toEqual(second.map(p => p.uri))
    expect(second.slice(0, 3)).toHaveLength(3)
  })
})

describe('rotate', () => {
  it('keeps every post and moves the start point', () => {
    const posts = [post('1'), post('2'), post('3')]
    const out = rotate(posts, 1)
    expect(out).toHaveLength(3)
    expect(out[0].uri).toBe(posts[1].uri)
  })
})
