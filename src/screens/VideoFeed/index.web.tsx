import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import {type RouteProp, useRoute} from '@react-navigation/native'

import {makeProfileLink} from '#/lib/routes/links'
import {type CommonNavigatorParams} from '#/lib/routes/types'
import {type FeedDescriptor, usePostFeedQuery} from '#/state/queries/post-feed'
import {UserAvatar} from '#/view/com/util/UserAvatar'
import {atoms as a} from '#/alf'
import {Link} from '#/components/Link'
import {loadHls} from '#/components/Post/Embed/VideoEmbed/VideoEmbedInner/loadHls'
import {phoneXText} from '#/features/phonex/i18n'
import {app} from '#/lexicons'
import * as bsky from '#/types/bsky'

type ReelItem = {
  key: string
  post: app.bsky.feed.defs.PostView
  video: app.bsky.embed.video.View
}

/**
 * الريلز على الويب. الشاشة الأصلية تعتمد مشغّل expo-video ولا تعمل على
 * الحاسوب، فبُنيت نسخة ويب بعنصر <video> وhls.js نفسهما المستخدمين في مقاطع
 * المنشورات، مع تمرير عمودي مقطعًا مقطعًا وتشغيل تلقائي للظاهر منها.
 */
export function VideoFeed() {
  const T = phoneXText()
  const {params} = useRoute<RouteProp<CommonNavigatorParams, 'VideoFeed'>>()

  const feedDesc = useMemo(() => {
    switch (params.type) {
      case 'feedgen':
        return `feedgen|${params.uri}` as unknown as FeedDescriptor
      case 'author':
        return `author|${params.did}|${params.filter}` as unknown as FeedDescriptor
      default:
        return 'phonex|reels' as unknown as FeedDescriptor
    }
  }, [params])

  const {
    data,
    error,
    isPending,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  } = usePostFeedQuery(feedDesc)

  const items = useMemo(() => {
    const reels: ReelItem[] = []
    for (const page of data?.pages ?? []) {
      for (const slice of page.slices) {
        const feedPost = slice.items.find(i => i.uri === slice.feedPostUri)
        if (!feedPost) continue
        const record = feedPost.post.record as app.bsky.feed.post.Main
        if (record.reply) continue
        const embed = feedPost.post.embed
        if (!bsky.isType(app.bsky.embed.video.view, embed) || !embed.playlist) {
          continue
        }
        reels.push({
          key: feedPost._reactKey,
          post: feedPost.post,
          video: embed,
        })
      }
    }
    return reels
  }, [data])

  const listRef = useRef<HTMLDivElement>(null)
  const [activeIndex, setActiveIndex] = useState(0)
  const [muted, setMuted] = useState(true)

  const onScroll = useCallback(() => {
    const el = listRef.current
    if (!el || !el.clientHeight) return
    const next = Math.round(el.scrollTop / el.clientHeight)
    setActiveIndex(prev => (prev === next ? prev : next))
    if (hasNextPage && !isFetchingNextPage && next >= items.length - 2) {
      void fetchNextPage()
    }
  }, [hasNextPage, isFetchingNextPage, fetchNextPage, items.length])

  const scrollBy = useCallback((direction: 1 | -1) => {
    const el = listRef.current
    if (!el) return
    el.scrollBy({top: direction * el.clientHeight, behavior: 'smooth'})
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown' || e.key === 'j') {
        e.preventDefault()
        scrollBy(1)
      } else if (e.key === 'ArrowUp' || e.key === 'k') {
        e.preventDefault()
        scrollBy(-1)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [scrollBy])

  if (isPending) {
    return (
      <View style={[styles.center, {backgroundColor: '#000'}]}>
        <ActivityIndicator color="#fff" />
        <Text style={[styles.note, {color: '#bbb'}]}>{T.loading}</Text>
      </View>
    )
  }

  if (items.length === 0) {
    return (
      <View style={[styles.center, {backgroundColor: '#000'}]}>
        <Text style={[styles.note, {color: '#fff'}]}>
          {error ? T.loadError : T.reelsEmpty}
        </Text>
      </View>
    )
  }

  return (
    <View style={[a.flex_1, {backgroundColor: '#000'}]}>
      <div
        ref={listRef}
        onScroll={onScroll}
        style={{
          height: '100%',
          overflowY: 'auto',
          scrollSnapType: 'y mandatory',
          scrollbarWidth: 'thin',
        }}>
        {items.map((item, index) => (
          <ReelSlide
            key={item.key}
            item={item}
            active={index === activeIndex}
            muted={muted}
            onToggleMute={() => setMuted(m => !m)}
          />
        ))}
        {isFetchingNextPage ? (
          <div
            style={{
              height: '100%',
              boxSizing: 'border-box',
              scrollSnapAlign: 'start',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
            <ActivityIndicator color="#fff" />
          </div>
        ) : null}
      </div>
    </View>
  )
}

function ReelSlide({
  item,
  active,
  muted,
  onToggleMute,
}: {
  item: ReelItem
  active: boolean
  muted: boolean
  onToggleMute: () => void
}) {
  const {post, video} = item
  const text = (post.record as app.bsky.feed.post.Main).text
  return (
    <div
      style={{
        height: '100%',
        boxSizing: 'border-box',
        scrollSnapAlign: 'start',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '10px 0',
      }}>
      <div
        style={{
          position: 'relative',
          height: '100%',
          width: 'min(100%, 460px)',
          borderRadius: 18,
          overflow: 'hidden',
          backgroundColor: '#000',
        }}>
        <ReelPlayer
          playlist={video.playlist}
          thumbnail={video.thumbnail}
          alt={video.alt}
          active={active}
          muted={muted}
        />

        <div
          style={{
            position: 'absolute',
            inset: 'auto 0 0 0',
            padding: '12px 14px 16px',
            background:
              'linear-gradient(to top, rgba(0,0,0,0.85), rgba(0,0,0,0))',
            display: 'flex',
            gap: 8,
          }}>
          <div style={{display: 'flex', alignItems: 'center', gap: 8}}>
            <UserAvatar type="user" size={32} avatar={post.author.avatar} />
            <Link
              to={makeProfileLink(post.author)}
              label={post.author.handle}
              style={{flexShrink: 1}}>
              <Text numberOfLines={1} style={styles.author}>
                {post.author.displayName || `@${post.author.handle}`}
              </Text>
            </Link>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={muted ? 'تشغيل الصوت' : 'كتم الصوت'}
              accessibilityHint=""
              onPress={onToggleMute}
              style={styles.muteBtn}>
              <Text style={styles.muteText}>{muted ? '🔇' : '🔊'}</Text>
            </Pressable>
          </div>
          {text ? (
            <Text numberOfLines={3} style={styles.caption}>
              {text}
            </Text>
          ) : null}
        </div>
      </div>
    </div>
  )
}

function ReelPlayer({
  playlist,
  thumbnail,
  alt,
  active,
  muted,
}: {
  playlist: string
  thumbnail?: string
  alt?: string
  active: boolean
  muted: boolean
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const hlsRef = useRef<{destroy: () => void} | null>(null)
  const [paused, setPaused] = useState(false)
  const [progress, setProgress] = useState(0)

  useEffect(() => {
    const el = videoRef.current
    if (!el || !playlist) return
    let cancelled = false
    void loadHls()
      .then(Hls => {
        if (cancelled) return
        if (Hls.isSupported()) {
          const hls = new Hls({capLevelToPlayerSize: true})
          hls.loadSource(playlist)
          hls.attachMedia(el)
          hlsRef.current = hls
        } else if (el.canPlayType('application/vnd.apple.mpegurl')) {
          el.src = playlist
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
      hlsRef.current?.destroy()
      hlsRef.current = null
    }
  }, [playlist])

  useEffect(() => {
    const el = videoRef.current
    if (!el) return
    if (!active) {
      el.pause()
      el.currentTime = 0
      setPaused(false)
      setProgress(0)
      return
    }
    el.muted = muted
    void el.play().then(
      () => setPaused(false),
      () => {
        el.muted = true
        void el.play().then(
          () => setPaused(false),
          () => {},
        )
      },
    )
  }, [active, muted])

  const togglePlay = useCallback(() => {
    const el = videoRef.current
    if (!el) return
    if (el.paused) {
      void el.play()
      setPaused(false)
    } else {
      el.pause()
      setPaused(true)
    }
  }, [])

  return (
    <div style={{position: 'relative', height: '100%', width: '100%'}}>
      <video
        ref={videoRef}
        poster={thumbnail}
        playsInline
        loop
        muted={muted}
        preload="metadata"
        aria-label={alt || undefined}
        onClick={togglePlay}
        onTimeUpdate={e => {
          const el = e.currentTarget
          if (el.duration) setProgress(el.currentTime / el.duration)
        }}
        style={{
          height: '100%',
          width: '100%',
          objectFit: 'contain',
          cursor: 'pointer',
          backgroundColor: '#000',
        }}
      />
      {paused ? (
        <div
          onClick={togglePlay}
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}>
          <div
            style={{
              width: 62,
              height: 62,
              borderRadius: 31,
              backgroundColor: 'rgba(0,0,0,0.55)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}>
            <Text style={styles.playGlyph}>▶</Text>
          </div>
        </div>
      ) : null}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: 3,
          backgroundColor: 'rgba(255,255,255,0.2)',
        }}>
        <div
          style={{
            height: '100%',
            width: `${Math.min(100, Math.max(0, progress * 100))}%`,
            backgroundColor: '#fff',
          }}
        />
      </div>
    </div>
  )
}

const styles = StyleSheet.create({
  center: {flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12},
  note: {fontSize: 14, textAlign: 'center'},
  author: {color: '#fff', fontSize: 14, fontWeight: '800'},
  caption: {color: '#f2f2f2', fontSize: 13, lineHeight: 19},
  muteBtn: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.18)',
  },
  muteText: {fontSize: 14},
  playGlyph: {fontSize: 26, color: '#fff'},
})
