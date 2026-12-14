import {type app} from '#/lexicons'

jest.mock('#/features/phonex/community', () => ({
  loadAppUsersFeed: jest.fn(() => Promise.resolve([])),
  loadCommunityPosts: jest.fn(() => Promise.resolve([])),
  PHONEX_USER_DIDS: [],
}))

import {ForYouFeedAPI} from '../foryou'

function post(text: string, handle: string, at: number) {
  return {
    $type: 'app.bsky.feed.defs#postView',
    uri: `at://did:plc:${handle}/app.bsky.feed.post/${at}`,
    cid: 'cid',
    author: {did: `did:plc:${handle}`, handle: `${handle}.test`},
    record: {
      $type: 'app.bsky.feed.post',
      text,
      createdAt: new Date(at).toISOString(),
    },
    indexedAt: new Date(at).toISOString(),
  } as unknown as app.bsky.feed.defs.PostView
}

const TAGGED = [
  post('منشور #هاتف', 'alice', 3_000),
  post('منشور #هاتف', 'bob', 2_000),
  post('#هاتف', 'carol', 1_000),
]
const UNTAGGED = [post('منشور بلا وسم', 'dave', 4_000)]

function fakeClient(searchPosts: app.bsky.feed.defs.PostView[]) {
  return {
    call: jest.fn((_def: unknown, params: Record<string, unknown>) =>
      Promise.resolve(
        params.hashtags
          ? {posts: searchPosts}
          : params.actor
            ? {feed: []}
            : {posts: []},
      ),
    ),
  } as never
}

describe('ForYouFeedAPI', () => {
  it('returns only app posts carrying the hidden tag', async () => {
    const api = new ForYouFeedAPI({client: fakeClient([...TAGGED, ...UNTAGGED])})
    const page = await api.fetch({cursor: undefined, limit: 50})
    expect(page.feed).toHaveLength(TAGGED.length)
    expect(
      page.feed.every(item =>
        String((item.post.record as {text?: string}).text).includes('#هاتف'),
      ),
    ).toBe(true)
    expect(page.feed[0].post.uri).toBe(TAGGED[0].uri)
  })

  it('reorders on refresh when nothing new was published', async () => {
    const api = new ForYouFeedAPI({client: fakeClient(TAGGED)})
    const first = await api.fetch({cursor: undefined, limit: 50})
    const second = await api.fetch({cursor: undefined, limit: 50})
    expect(second.feed.map(item => item.post.uri).sort()).toEqual(
      first.feed.map(item => item.post.uri).sort(),
    )
    expect(second.feed[0].post.uri).not.toBe(first.feed[0].post.uri)
  })

  it('puts a newly published post first', async () => {
    const client = fakeClient(TAGGED) as unknown as {
      call: jest.Mock
    }
    const api = new ForYouFeedAPI({client: client as never})
    await api.fetch({cursor: undefined, limit: 50})
    const newer = post('جديد #هاتف', 'erin', 9_000)
    client.call.mockImplementation(
      (_def: unknown, params: Record<string, unknown>) =>
        Promise.resolve(
          params.hashtags
            ? {posts: [newer, ...TAGGED]}
            : params.actor
              ? {feed: []}
              : {posts: []},
        ),
    )
    const page = await api.fetch({cursor: undefined, limit: 50})
    expect(page.feed[0].post.uri).toBe(newer.uri)
  })
})
