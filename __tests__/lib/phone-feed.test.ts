/* oxlint-disable typescript/no-explicit-any, typescript/no-unsafe-member-access, typescript/no-unsafe-argument, typescript/no-unsafe-assignment, typescript/require-await, typescript/no-unnecessary-type-assertion */
import {beforeEach, describe, expect, it, jest} from '@jest/globals'

import {PhoneFeedAPI} from '#/lib/api/feed/phone'

type Post = any

let seq = 0

function makePost(text: string, extra: Record<string, unknown> = {}): Post {
  seq++
  return {
    uri: `at://did:plc:test/app.bsky.feed.post/${seq}`,
    cid: `cid-${seq}`,
    author: {did: 'did:plc:test', handle: 'test.bsky.social'},
    record: {
      $type: 'app.bsky.feed.post',
      text,
      createdAt: new Date(2026, 0, 1, 0, 0, seq).toISOString(),
      langs: ['ar'],
      ...extra,
    },
    indexedAt: new Date(2026, 5, 1).toISOString(),
  }
}

function makeReply(text: string): Post {
  return makePost(text, {
    reply: {
      root: {uri: 'at://did:plc:test/app.bsky.feed.post/root', cid: 'root'},
      parent: {uri: 'at://did:plc:test/app.bsky.feed.post/parent', cid: 'p'},
    },
  })
}

/** عميل وهمي: كل بحث وسم يعيد منشورًا واحدًا يحمل الوسم. */
function makeClient() {
  const calls: string[] = []
  const client = {
    call: async (_ns: unknown, params: {query: string}) => {
      calls.push(params.query)
      return {posts: [makePost(`#${params.query} خدمة`)]}
    },
  }
  return {client: client as any, calls}
}

let community: Post[] = []
const fetchMock = jest.fn(async (_url: string) => ({
  ok: true,
  json: async () => ({posts: community}),
}))

beforeEach(() => {
  community = []
  fetchMock.mockClear()
  ;(global as any).fetch = fetchMock
})

describe('PhoneFeedAPI', () => {
  it('shows only app users posts tagged #هاتف, without replies', async () => {
    community = [
      makePost('#هاتف شاشة مكسورة'),
      makePost('منشور بلا وسم'),
      makeReply('#هاتف رد'),
    ]
    const {client} = makeClient()
    const api = new PhoneFeedAPI({client})

    const page = await api.fetch({cursor: undefined, limit: 30})

    /* منشور التطبيق أولًا، ثم محتوى الشبكة بعده. */
    expect(page.feed[0].post.record.text).toContain('#هاتف')
    expect(page.feed[0].post.record.reply).toBeUndefined()
    expect(
      page.feed.filter((i: any) => i.post.record.text === 'منشور بلا وسم'),
    ).toHaveLength(0)
    expect(
      page.feed.filter((i: any) => i.post.record.reply !== undefined),
    ).toHaveLength(0)
  })

  it('continues with repair and maintenance tags after app posts run out', async () => {
    community = [makePost('#هاتف منشور واحد')]
    const {client, calls} = makeClient()
    const api = new PhoneFeedAPI({client})

    const first = await api.fetch({cursor: undefined, limit: 30})
    expect(first.feed[0].post.record.text).toContain('#هاتف')
    expect(calls.length).toBeGreaterThan(0)
    expect(calls).toContain('صيانة_هواتف')
    expect(calls).toContain('PhoneRepair')
    /* كل ما يعود من الشبكة يحمل وسمًا مسموحًا */
    for (const item of first.feed.slice(1)) {
      expect(item.post.record.text).toMatch(
        /#(صيانة_هواتف|إصلاح_هواتف|اصلاح_هواتف|تصليح_هواتف|PhoneRepair|MobileRepair|PhoneMaintenance|Phone_Repair)/,
      )
    }
  })

  it('never returns replies coming from the network search', async () => {
    const api = new PhoneFeedAPI({
      client: {
        call: async (_ns: unknown, params: {query: string}) => ({
          posts: [makePost(`#${params.query}`), makeReply(`#${params.query}`)],
        }),
      } as any,
    })

    const page = await api.fetch({cursor: undefined, limit: 30})

    expect(page.feed.length).toBeGreaterThan(0)
    for (const item of page.feed) {
      expect(item.post.record.reply).toBeUndefined()
    }
    const uris = page.feed.map(p => p.post.uri)
    expect(new Set(uris).size).toBe(uris.length)
  })

  it('does not repeat a post that appears under two tags', async () => {
    const shared = makePost('#صيانة_هواتف مشترك')
    const api = new PhoneFeedAPI({
      client: {
        call: async (_ns: unknown, params: {query: string}) => ({
          posts: [shared, makePost(`#${params.query}`)],
        }),
      } as any,
    })

    const page = await api.fetch({cursor: undefined, limit: 30})
    const uris = page.feed.map(p => p.post.uri)
    expect(uris.filter(u => u === shared.uri).length).toBe(1)
  })

  it('shows the real publish time, not the search index time', async () => {
    const created = '2025-03-04T05:06:07.000Z'
    community = [makePost('#هاتف', {createdAt: created})]
    const {client} = makeClient()

    const page = await new PhoneFeedAPI({client}).fetch({
      cursor: undefined,
      limit: 30,
    })

    expect(page.feed[0].post.indexedAt).toBe(created)
  })

  it('changes the order on refresh when nothing new arrived', async () => {
    community = [
      makePost('#هاتف أول'),
      makePost('#هاتف ثاني'),
      makePost('#هاتف ثالث'),
    ]
    const {client} = makeClient()

    const first = await new PhoneFeedAPI({client}).fetch({
      cursor: undefined,
      limit: 30,
    })
    const second = await new PhoneFeedAPI({client}).fetch({
      cursor: undefined,
      limit: 30,
    })

    const firstApp = first.feed.slice(0, 3).map((p: any) => p.post.uri)
    const secondApp = second.feed.slice(0, 3).map((p: any) => p.post.uri)
    expect(firstApp).not.toEqual(secondApp)
    expect(new Set(secondApp).size).toBe(3)
  })
})
