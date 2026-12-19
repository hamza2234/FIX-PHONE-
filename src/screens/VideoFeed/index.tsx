import {memo, useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {
  ActivityIndicator,
  I18nManager,
  type ListRenderItem,
  Pressable,
  ScrollView,
  type StyleProp,
  type TextStyle,
  useWindowDimensions,
  View,
} from 'react-native'
import {
  Gesture,
  GestureDetector,
  type NativeGesture,
  useNativeGesture,
} from 'react-native-gesture-handler'
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated'
import {
  useSafeAreaFrame,
  useSafeAreaInsets,
} from 'react-native-safe-area-context'
import {scheduleOnRN} from 'react-native-worklets'
import {useEvent, useEventListener} from 'expo'
import {Image, type ImageStyle} from 'expo-image'
import {LinearGradient} from 'expo-linear-gradient'
import {createVideoPlayer, type VideoPlayer, VideoView} from 'expo-video'
import {AtUri} from '@atproto/syntax'
import {type ModerationDecision} from '@bsky/sdk/moderation'
import {RichText as RichTextAPI} from '@bsky/sdk/richtext'
import {Trans, useLingui} from '@lingui/react/macro'
import {
  type ListViewToken as ViewToken,
  type ViewabilityConfig,
} from '@react-native/virtualized-lists'
import {
  type RouteProp,
  useFocusEffect,
  useIsFocused,
  useNavigation,
  useRoute,
} from '@react-navigation/native'
import {type NativeStackScreenProps} from '@react-navigation/native-stack'

import {getCurrentState, useOnAppStateChange} from '#/lib/appState'
import {useHaptics} from '#/lib/haptics'
import {useNonReactiveCallback} from '#/lib/hooks/useNonReactiveCallback'
import {useOpenComposer} from '#/lib/hooks/useOpenComposer'
import {
  createPlaybackDurationTracker,
  hasPlaybackStarted,
} from '#/lib/media/video/analytics'
import {
  createPlaybackTelemetry,
  type PlaybackTelemetry,
} from '#/lib/media/video/playbackTelemetry'
import {getHomeNavigationAction} from '#/lib/routes/navigation'
import {
  type CommonNavigatorParams,
  type NavigationProp,
} from '#/lib/routes/types'
import {useIsRTL} from '#/lib/rtl'
import {sanitizeDisplayName} from '#/lib/strings/display-names'
import {cleanError} from '#/lib/strings/errors'
import {sanitizeDisplayHandle} from '#/lib/strings/handles'
import {postTimestamp} from '#/lib/strings/time'
import {logger} from '#/logger'
import {
  POST_TOMBSTONE,
  type Shadow,
  usePostShadow,
} from '#/state/cache/post-shadow'
import {useProfileShadow} from '#/state/cache/profile-shadow'
import {useFeedInfo} from '#/state/queries/feed'
import {
  usePostLikeMutationQueue,
  usePostRepostMutationQueue,
} from '#/state/queries/post'
import {
  type FeedDescriptor,
  type FeedPostSliceItem,
  usePostFeedQuery,
} from '#/state/queries/post-feed'
import {useProfileFollowMutationQueue} from '#/state/queries/profile'
import {useRequireAuth, useSession} from '#/state/session'
import {useSetLightStatusBar} from '#/state/shell/light-status-bar'
import {List, type ListMethods} from '#/view/com/util/List'
import {UserAvatar} from '#/view/com/util/UserAvatar'
import {ThreadComposePrompt} from '#/screens/PostThread/components/ThreadComposePrompt'
import {Header} from '#/screens/VideoFeed/components/Header'
import {atoms as a, ios, platform, ThemeProvider, useTheme} from '#/alf'
import {setSystemUITheme} from '#/alf/util/systemUI'
import {Button, ButtonIcon, ButtonText} from '#/components/Button'
import * as Dialog from '#/components/Dialog'
import {Divider} from '#/components/Divider'
import {ArrowLeft_Stroke2_Corner0_Rounded as ArrowLeftIcon} from '#/components/icons/Arrow'
import {ArrowShareRight_Stroke2_Corner2_Rounded as ShareIcon} from '#/components/icons/ArrowShareRight'
import {
  Bookmark_Filled_Corner0_Rounded as BookmarkFilledIcon,
  Bookmark_Stroke2_Corner0_Rounded as BookmarkIcon,
} from '#/components/icons/Bookmark'
import {Bubble_Stroke2_Corner2_Rounded as BubbleIcon} from '#/components/icons/Bubble'
import {Check_Stroke2_Corner0_Rounded as CheckIcon} from '#/components/icons/Check'
import {EyeSlash_Stroke2_Corner0_Rounded as Eye} from '#/components/icons/EyeSlash'
import {
  Heart2_Filled_Stroke2_Corner0_Rounded as HeartFilledIcon,
  Heart2_Stroke2_Corner0_Rounded as HeartIcon,
} from '#/components/icons/Heart2'
import {Leaf_Stroke2_Corner0_Rounded as LeafIcon} from '#/components/icons/Leaf'
import {MusicNote_Stroke2_Corner0_Rounded as MusicIcon} from '#/components/icons/MusicNote'
import {
  Repost_Stroke2_Corner2_Rounded as RepostIcon,
  RepostRepost_Stroke2_Corner2_Rounded as RepostActiveIcon,
} from '#/components/icons/Repost'
import {KeepAwake} from '#/components/KeepAwake'
import * as Layout from '#/components/Layout'
import {Link} from '#/components/Link'
import {ListFooter} from '#/components/Lists'
import * as Hider from '#/components/moderation/Hider'
import * as ReportDialogMetadataContext from '#/components/moderation/ReportDialog/ReportDialogMetadataContext'
import {PostControls} from '#/components/PostControls'
import {usePostBookmark} from '#/components/PostControls/BookmarkButton'
import {PostControlButton} from '#/components/PostControls/PostControlButton'
import {ShareMenuButton} from '#/components/PostControls/ShareMenu'
import {useFormatPostStatCount} from '#/components/PostControls/util'
import {RichText} from '#/components/RichText'
import {Text} from '#/components/Typography'
import {useAnalytics} from '#/analytics'
import {IS_ANDROID} from '#/env'
import {
  FeedFeedbackProvider,
  FeedItemProvider,
  useFeedFeedback,
  useFeedFeedbackContext,
  useFeedItemFeedback,
} from '#/features/feedFeedback'
import {usePostFeedQuery as useFollowingV2PostFeedQuery} from '#/features/followingV2/home/queries/postFeed'
import {app} from '#/lexicons'
import * as bsky from '#/types/bsky'
import {ReelsCommentsSheet} from './components/CommentsSheet'
import {
  pauseAllReels,
  registerReelPlayer,
  shouldPlayReel,
  unregisterReelPlayer,
} from './reelAudio'

export {pauseAllReels, registerReelPlayer, shouldPlayReel}
import {Scrubber, VIDEO_PLAYER_BOTTOM_INSET} from './components/Scrubber'

function createThreeVideoPlayers(
  sources?: [string, string, string],
): [VideoPlayer, VideoPlayer, VideoPlayer] {
  // android is typically slower and can't keep up with a 0.1 interval
  const eventInterval = platform({
    ios: 0.2,
    android: 0.5,
    default: 0.2,
  })
  const p1 = createVideoPlayer(sources?.[0] ?? '')
  const p2 = createVideoPlayer(sources?.[1] ?? '')
  const p3 = createVideoPlayer(sources?.[2] ?? '')
  ;[p1, p2, p3].forEach(p => {
    p.loop = true
    p.timeUpdateEventInterval = eventInterval
    /*
     * Keep a few seconds buffered ahead so the next reel starts on the first
     * frame, and start before the default two-second buffer is full.
     */
    try {
      p.bufferOptions = {
        preferredForwardBufferDuration: 6,
        minBufferForPlayback: 0.8,
        waitsToMinimizeStalling: false,
      }
    } catch {}
    registerReelPlayer(p)
  })
  return [p1, p2, p3]
}

export function VideoFeed({}: NativeStackScreenProps<
  CommonNavigatorParams,
  'VideoFeed' | 'Reels'
>) {
  const {top} = useSafeAreaInsets()
  const {params} = useRoute<RouteProp<CommonNavigatorParams, 'VideoFeed'>>()

  const t = useTheme()
  useFocusEffect(
    useCallback(() => {
      setSystemUITheme('lightbox', t)
      return () => {
        setSystemUITheme('theme', t)
      }
    }, [t]),
  )

  const isFocused = useIsFocused()
  useSetLightStatusBar(isFocused)
  const [reelsTab, setReelsTab] = useState<'you' | 'discover'>('you')

  /*
   * لا صوت خارج شاشة الريلز: مغادرة الشاشة أو تصغير التطبيق أو تبديل تبويب
   * الريلز يوقف كل المشغّلات المسجّلة، لا الفيديو المرئي وحده.
   */
  useFocusEffect(
    useCallback(() => {
      return () => pauseAllReels()
    }, []),
  )
  useOnAppStateChange(state => {
    if (state !== 'active') pauseAllReels()
  })

  return (
    <ThemeProvider theme="dark">
      <Layout.Screen
        minimalShell={params.mode !== 'reels'}
        fullBleed
        noInsetTop
        style={{backgroundColor: 'black'}}>
        <KeepAwake />
        <View
          style={[
            a.absolute,
            a.z_50,
            {top: 0, left: 0, right: 0, paddingTop: top},
          ]}>
          {params.mode === 'reels' ? (
            <View
              style={[
                a.flex_row,
                a.align_center,
                a.justify_center,
                {height: 44, gap: 26},
              ]}>
              {(['you', 'discover'] as const).map(k => (
                <Pressable
                  key={k}
                  onPress={() => {
                    pauseAllReels()
                    setReelsTab(k)
                  }}
                  hitSlop={12}
                  accessibilityRole="tab"
                  accessibilityState={{selected: reelsTab === k}}>
                  <Text
                    style={[
                      a.text_md,
                      k === reelsTab && a.font_bold,
                      {
                        color:
                          k === reelsTab ? 'white' : 'rgba(255,255,255,0.6)',
                      },
                    ]}>
                    {k === 'you' ? 'For You' : 'اكتشف'}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : (
            <Header sourceContext={params} />
          )}
        </View>
        <Feed key={reelsTab} reelsTab={reelsTab} />
      </Layout.Screen>
    </ThemeProvider>
  )
}

const viewabilityConfig = {
  itemVisiblePercentThreshold: 100,
  minimumViewTime: 0,
} satisfies ViewabilityConfig

type CurrentSource = {
  source: string
} | null

type VideoItem = {
  moderation: ModerationDecision
  post: app.bsky.feed.defs.PostView
  video: app.bsky.embed.video.View
  feedContext: string | undefined
  reqId: string | undefined
}

function Feed({reelsTab = 'you'}: {reelsTab?: 'you' | 'discover'}) {
  const {params} = useRoute<RouteProp<CommonNavigatorParams, 'VideoFeed'>>()
  const isFocused = useIsFocused()
  /*
   * الصوت كان يعود بعد مغادرة الشاشة لأن تحديث الحالة (وصول صفحات جديدة أو
   * تغيّر العنصر المرئي) يستدعي play() من جديد. نقرأ التركيز من مرجع حتى لا
   * يشغّل شيءٌ مشغّلًا بعد الخروج.
   */
  const isFocusedRef = useRef(isFocused)
  isFocusedRef.current = isFocused
  const {hasSession} = useSession()
  const {height} = useSafeAreaFrame()
  /*
   * على شاشة عريضة يمتد الفيديو إلى عرض النافذة كله فتصبح التعليقات والأزرار
   * متباعدة بلا معنى. نحصره في عمود بعرض الهاتف ونوسّطه، كما تفعل تطبيقات
   * الريلز على الحاسوب.
   */
  const {width: windowWidth} = useWindowDimensions()
  const wideStage = windowWidth >= 900
  const stageStyle = wideStage
    ? {
        width: Math.min(windowWidth - 48, 460),
        alignSelf: 'center' as const,
        borderRadius: 20,
        overflow: 'hidden' as const,
        borderWidth: 1,
        borderColor: 'rgba(255,255,255,0.08)',
      }
    : undefined

  const feedDesc = useMemo(() => {
    switch (params.type) {
      case 'feedgen':
        return `feedgen|${params.uri}` as const
      case 'author':
        return `author|${params.did}|${params.filter}` as const
      case 'phonex':
        /*
         * الريلز مقطع فيديو فقط. الخلاصة العامة تخلط منشورات نصية وأجنبية،
         * فكانت الريلز تنتهي بعد مقاطع قليلة؛ الخلاصة المخصصة تعيد المقاطع
         * العربية وحدها وتستمر بلا نهاية.
         */
        return 'phonex|reels' as unknown as FeedDescriptor
      default:
        throw new Error(`Invalid video feed params ${JSON.stringify(params)}`)
    }
  }, [params, reelsTab])
  const feedUri = params.type === 'feedgen' ? params.uri : undefined
  const {data: feedInfo} = useFeedInfo(feedUri)
  const feedFeedback = useFeedFeedback(
    feedInfo ?? undefined,
    hasSession,
    'feed',
  )
  const feedParams =
    params.type === 'feedgen' && params.sourceInterstitial !== 'none'
      ? {feedCacheKey: params.sourceInterstitial}
      : undefined
  /*
   * Opened from the Following v2 fork of Home, the grid's pages are under the
   * fork's query key, so read them from there to keep the starting post and
   * the pages already loaded.
   */
  const isFollowingV2 = params.type === 'feedgen' && params.followingV2 === true
  const legacyQuery = usePostFeedQuery(feedDesc, feedParams, {
    enabled: !isFollowingV2,
  })
  const followingV2Query = useFollowingV2PostFeedQuery(feedDesc, feedParams, {
    enabled: isFollowingV2,
  })
  const {
    data,
    error,
    hasNextPage,
    isFetchingNextPage,
    isPending,
    fetchNextPage,
    refetch,
  } = isFollowingV2 ? followingV2Query : legacyQuery

  const videos = useMemo(() => {
    let vids =
      data?.pages.flatMap(page => {
        const items: {
          _reactKey: string
          moderation: ModerationDecision
          post: app.bsky.feed.defs.PostView
          video: app.bsky.embed.video.View
          feedContext: string | undefined
          reqId: string | undefined
        }[] = []
        for (const slice of page.slices) {
          const feedPost = slice.items.find(
            item => item.uri === slice.feedPostUri,
          )
          if (
            feedPost &&
            !(feedPost.post.record as app.bsky.feed.post.Main).reply &&
            bsky.isType(app.bsky.embed.video.view, feedPost.post.embed)
          ) {
            items.push({
              _reactKey: feedPost._reactKey,
              moderation: feedPost.moderation,
              post: feedPost.post,
              video: feedPost.post.embed,
              feedContext: slice.feedContext,
              reqId: slice.reqId,
            })
          }
        }
        return items
      }) ?? []
    const startingVideoIndex = vids?.findIndex(video => {
      return video.post.uri === params.initialPostUri
    })
    if (vids && startingVideoIndex && startingVideoIndex > -1) {
      vids = vids.slice(startingVideoIndex)
    }
    return vids
  }, [data, params.initialPostUri])

  const [currentSources, setCurrentSources] = useState<
    [CurrentSource, CurrentSource, CurrentSource]
  >([null, null, null])
  /*
   * Mirrors `currentSources` synchronously. Swiping fast fires several
   * viewability callbacks before React re-renders; reading the state there
   * left a player mapped to the wrong video, so the item never became active
   * and stayed on a black frame.
   */
  const sourcesRef = useRef<[CurrentSource, CurrentSource, CurrentSource]>([
    null,
    null,
    null,
  ])

  const [players, setPlayers] = useState<
    [VideoPlayer, VideoPlayer, VideoPlayer] | null
  >(null)

  // أوقف الفيديو فورًا عند مغادرة الشاشة (تبويب آخر أو شاشة فوقها)
  useFocusEffect(
    useCallback(() => {
      return () => {
        players?.forEach(p => {
          try {
            p.pause()
          } catch {}
        })
      }
    }, [players]),
  )

  const [currentIndex, setCurrentIndex] = useState(0)
  const currentIndexRef = useRef(0)

  /*
   * مصدر واحد للصوت: أي مشغّل غير الحالي يُسكت فورًا عند تبديل العنصر، حتى لو
   * تخطّى التمرير السريع عنصرًا فبقي مشغّله يعمل مع الجديد.
   */
  useEffect(() => {
    if (!players) return
    players.forEach((p, i) => {
      if (i === currentIndex % 3) return
      try {
        p.pause()
      } catch {}
    })
  }, [players, currentIndex])

  // عند مغادرة الشاشة لا يبقى أي صوت يعمل في الخلفية.
  useEffect(() => {
    if (isFocused) return
    players?.forEach(p => {
      try {
        p.pause()
      } catch {}
    })
  }, [isFocused, players])

  /*
   * Reels run dry when a page holds no videos: the list falls through to the
   * footer, which fills the screen with the loading spinner and then black.
   * Keep pulling pages in the background until a few videos are queued, and
   * stop after a run of pages that bring none.
   */
  const dryPagesRef = useRef(0)
  const [isExhausted, setIsExhausted] = useState(false)
  useEffect(() => {
    if (!hasNextPage || isFetchingNextPage) return
    if (videos.length - currentIndex >= 3) {
      dryPagesRef.current = 0
      setIsExhausted(false)
      return
    }
    if (dryPagesRef.current >= 10) {
      // لا مزيد من المقاطع: نُنهي التحميل بدل مؤشر يدور إلى الأبد.
      setIsExhausted(true)
      return
    }
    dryPagesRef.current += 1
    void fetchNextPage()
  }, [
    videos.length,
    currentIndex,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  ])

  const scrollGesture = useNativeGesture()

  const renderItem: ListRenderItem<VideoItem> = useCallback(
    ({item, index}) => {
      const {post, video} = item
      const player = players?.[index % 3]
      const currentSource = sourcesRef.current[index % 3]

      return (
        <VideoItem
          player={player}
          post={post}
          embed={video}
          active={
            isFocused &&
            index === currentIndex &&
            currentSource?.source === video.playlist
          }
          adjacent={index === currentIndex - 1 || index === currentIndex + 1}
          moderation={item.moderation}
          scrollGesture={scrollGesture}
          feedContext={item.feedContext}
          reqId={item.reqId}
          reels={params.mode === 'reels'}
        />
      )
    },
    [
      players,
      currentIndex,
      isFocused,
      currentSources,
      scrollGesture,
      params.mode,
    ],
  )

  const updateVideoState = useCallback(
    (index: number) => {
      if (!videos.length) return

      const prevSlice = videos.at(index - 1)
      const prevPost = prevSlice?.post
      const prevEmbed = prevPost?.embed
      const prevVideo =
        prevEmbed && bsky.isType(app.bsky.embed.video.view, prevEmbed)
          ? prevEmbed.playlist
          : null
      const currSlice = videos.at(index)
      const currPost = currSlice?.post
      const currEmbed = currPost?.embed
      const currVideo =
        currEmbed && bsky.isType(app.bsky.embed.video.view, currEmbed)
          ? currEmbed.playlist
          : null
      const currVideoModeration = currSlice?.moderation
      const nextSlice = videos.at(index + 1)
      const nextPost = nextSlice?.post
      const nextEmbed = nextPost?.embed
      const nextVideo =
        nextEmbed && bsky.isType(app.bsky.embed.video.view, nextEmbed)
          ? nextEmbed.playlist
          : null

      const prevPlayerCurrentSource = sourcesRef.current[(index + 2) % 3]
      const currPlayerCurrentSource = sourcesRef.current[index % 3]
      const nextPlayerCurrentSource = sourcesRef.current[(index + 1) % 3]

      if (!players) {
        const args = ['', '', ''] satisfies [string, string, string]
        if (prevVideo) args[(index + 2) % 3] = prevVideo
        if (currVideo) args[index % 3] = currVideo
        if (nextVideo) args[(index + 1) % 3] = nextVideo
        const [player1, player2, player3] = createThreeVideoPlayers(args)

        setPlayers([player1, player2, player3])

        if (currVideo) {
          const currPlayer = [player1, player2, player3][index % 3]
          if (
            shouldPlayReel({focused: isFocusedRef.current, moderated: false})
          ) {
            currPlayer.play()
          }
        }
      } else {
        const [player1, player2, player3] = players

        const prevPlayer = [player1, player2, player3][(index + 2) % 3]
        const currPlayer = [player1, player2, player3][index % 3]
        const nextPlayer = [player1, player2, player3][(index + 1) % 3]

        if (prevVideo && prevVideo !== prevPlayerCurrentSource?.source) {
          prevPlayer.replace(prevVideo)
        }
        prevPlayer.pause()

        if (currVideo) {
          if (currVideo !== currPlayerCurrentSource?.source) {
            currPlayer.replace(currVideo)
          }
          const moderated = Boolean(
            currVideoModeration &&
            (currVideoModeration.ui('contentView').blur ||
              currVideoModeration.ui('contentMedia').blur),
          )
          if (shouldPlayReel({focused: isFocusedRef.current, moderated})) {
            currPlayer.play()
          } else {
            currPlayer.pause()
          }
        }

        if (nextVideo && nextVideo !== nextPlayerCurrentSource?.source) {
          nextPlayer.replace(nextVideo)
        }
        nextPlayer.pause()
      }

      const updatedSources: [CurrentSource, CurrentSource, CurrentSource] = [
        ...sourcesRef.current,
      ]
      if (prevVideo && prevVideo !== prevPlayerCurrentSource?.source) {
        updatedSources[(index + 2) % 3] = {
          source: prevVideo,
        }
      }
      if (currVideo && currVideo !== currPlayerCurrentSource?.source) {
        updatedSources[index % 3] = {
          source: currVideo,
        }
      }
      if (nextVideo && nextVideo !== nextPlayerCurrentSource?.source) {
        updatedSources[(index + 1) % 3] = {
          source: nextVideo,
        }
      }

      const sourcesChanged = [0, 1, 2].some(
        i => updatedSources[i]?.source !== sourcesRef.current[i]?.source,
      )
      if (sourcesChanged) {
        sourcesRef.current = updatedSources
        setCurrentSources(updatedSources)
      }
    },
    [videos, players],
  )

  const [isRefreshing, setIsRefreshing] = useState(false)
  const listRef = useRef<ListMethods | null>(null)
  const onRefresh = useCallback(() => {
    setIsRefreshing(true)
    currentIndexRef.current = 0
    setCurrentIndex(0)
    dryPagesRef.current = 0
    setIsExhausted(false)
    void Promise.resolve(refetch?.()).finally(() => {
      setIsRefreshing(false)
      listRef.current?.scrollToOffset({offset: 0, animated: false})
      updateVideoState(0)
    })
  }, [refetch, updateVideoState])

  const updateVideoStateInitially = useNonReactiveCallback(() => {
    updateVideoState(currentIndex)
  })

  const playersRef = useRef(players)
  playersRef.current = players

  useFocusEffect(
    useCallback(() => {
      if (!playersRef.current) {
        // create players, set sources, start playing
        updateVideoStateInitially()
      }
      return () => {
        const current = playersRef.current
        if (current) {
          // release players when the screen loses focus or unmounts
          current.forEach(p => {
            try {
              p.pause()
            } catch {}
            unregisterReelPlayer(p)
            try {
              p.release()
            } catch {}
          })
          playersRef.current = null
          setPlayers(null)
        }
      }
    }, [updateVideoStateInitially]),
  )

  const onViewableItemsChanged = useCallback(
    ({viewableItems}: {viewableItems: ViewToken[]; changed: ViewToken[]}) => {
      if (viewableItems[0]?.index != null) {
        const newIndex = viewableItems[0].index
        currentIndexRef.current = newIndex
        setCurrentIndex(newIndex)
        updateVideoState(newIndex)
      }
    },
    [updateVideoState],
  )

  /*
   * Silence the outgoing video the moment the finger moves, instead of
   * waiting for the next item to become fully visible and start playing.
   */
  /*
   * إسكات المقطع الظاهر فقط عند بدء السحب: إيقاف المشغّلات الثلاثة كان يقطع
   * تحميل المقطع التالي فيبدأ التشغيل متقطعًا بعد التمرير.
   */
  const pauseActiveVideo = useCallback(() => {
    try {
      players?.[currentIndexRef.current % 3]?.pause()
    } catch {}
  }, [players])

  const resumeCurrentVideo = useCallback(() => {
    updateVideoState(currentIndexRef.current)
  }, [updateVideoState])

  const renderEndMessage = useCallback(() => <EndMessage />, [])

  /*
   * كل عنصر بشاشة كاملة بالضبط، فإبلاغ القائمة بالأبعاد يمنع قياسًا غير
   * متزامن لكل عنصر أثناء التمرير ويجعل الانتقال بين المقاطع فوريًا.
   */
  const getItemLayout = useCallback(
    (_data: ArrayLike<VideoItem> | null | undefined, index: number) => ({
      length: height,
      offset: height * index,
      index,
    }),
    [height],
  )

  return (
    <FeedFeedbackProvider value={feedFeedback}>
      <GestureDetector gesture={scrollGesture}>
        <List
          ref={listRef}
          style={stageStyle}
          disableTabletLayout
          data={videos}
          renderItem={renderItem}
          keyExtractor={keyExtractor}
          initialNumToRender={3}
          maxToRenderPerBatch={3}
          windowSize={6}
          pagingEnabled={true}
          getItemLayout={getItemLayout}
          onEndReachedThreshold={2}
          ListFooterComponent={
            <ListFooter
              hasNextPage={hasNextPage && !isExhausted}
              isFetchingNextPage={isFetchingNextPage && !isExhausted}
              error={cleanError(error)}
              onRetry={fetchNextPage}
              height={height}
              showEndMessage
              renderEndMessage={renderEndMessage}
              style={[a.justify_center, a.border_0]}
            />
          }
          ListEmptyComponent={
            /*
             * أثناء أول تحميل لا نُظهر رسالة «لا توجد مقاطع»: تظهر لحظة ثم
             * تختفي فتضلّل المستخدم. مؤشر دوّار فقط حتى تصل أول صفحة.
             */
            isPending || isFetchingNextPage ? (
              <View
                style={[a.flex_1, a.justify_center, a.align_center, {height}]}>
                <ActivityIndicator size="large" color="#fff" />
              </View>
            ) : isExhausted || !hasNextPage ? (
              <View
                style={[a.flex_1, a.justify_center, a.align_center, {height}]}>
                <Text style={[a.text_md, a.text_center, {color: '#fff'}]}>
                  لا توجد مقاطع الآن. اسحب للأسفل للتحديث.
                </Text>
              </View>
            ) : undefined
          }
          onEndReached={() => {
            if (hasNextPage && !isFetchingNextPage) {
              void fetchNextPage()
            }
          }}
          showsVerticalScrollIndicator={false}
          onViewableItemsChanged={onViewableItemsChanged}
          viewabilityConfig={viewabilityConfig}
          refreshing={isRefreshing}
          onRefresh={onRefresh}
          onDragBegin={pauseActiveVideo}
          onDragEnd={resumeCurrentVideo}
        />
      </GestureDetector>
    </FeedFeedbackProvider>
  )
}

function keyExtractor(item: FeedPostSliceItem) {
  return item._reactKey
}

let VideoItem = ({
  player,
  post,
  embed,
  active,
  adjacent,
  scrollGesture,
  moderation,
  feedContext,
  reqId,
  reels = false,
}: {
  player?: VideoPlayer
  post: app.bsky.feed.defs.PostView
  embed: app.bsky.embed.video.View
  active: boolean
  adjacent: boolean
  scrollGesture: NativeGesture
  moderation?: ModerationDecision
  feedContext: string | undefined
  reqId: string | undefined
  reels?: boolean
}): React.ReactNode => {
  const ax = useAnalytics()
  const postShadow = usePostShadow(post)
  const {width, height} = useSafeAreaFrame()
  const {sendInteraction, feedDescriptor} = useFeedFeedbackContext()
  const hasTrackedView = useRef(false)
  const hasTrackedVideoImpression = useRef(false)

  useEffect(() => {
    if (active) {
      if (!hasTrackedVideoImpression.current) {
        hasTrackedVideoImpression.current = true
        ax.metric('video:impression', {
          postUri: post.uri,
          postAuthorDid: post.author.did,
          context: 'immersiveFeed',
          presentation: embed.presentation === 'gif' ? 'gif' : 'video',
        })
      }
      sendInteraction({
        item: post.uri,
        event: 'app.bsky.feed.defs#interactionSeen',
        feedContext,
        reqId,
      })

      // Track post:view event
      if (!hasTrackedView.current) {
        hasTrackedView.current = true
        ax.metric('post:view', {
          uri: post.uri,
          authorDid: post.author.did,
          isReply: !!post.record.reply,
          logContext: 'ImmersiveVideo',
          feedDescriptor,
        })
      }
    }
  }, [
    ax,
    active,
    post.uri,
    post.author.did,
    embed.presentation,
    feedContext,
    reqId,
    sendInteraction,
    feedDescriptor,
  ])

  // TODO: high-performance android phones should also
  // be capable of rendering 3 video players, but currently
  // we can't distinguish between them
  const shouldRenderVideo = active || ios(adjacent)

  const content = (
    <View style={[a.relative, {height, width}]}>
      {postShadow === POST_TOMBSTONE ? (
        <View
          style={[
            a.absolute,
            a.inset_0,
            a.z_20,
            a.align_center,
            a.justify_center,
            {backgroundColor: 'rgba(0, 0, 0, 0.8)'},
          ]}>
          <Text
            style={[
              a.text_2xl,
              a.font_bold,
              a.text_center,
              a.leading_tight,
              a.mx_xl,
            ]}>
            <Trans>Post has been deleted</Trans>
          </Text>
        </View>
      ) : (
        <>
          <VideoItemPlaceholder embed={embed} fullBleed={reels} />
          {shouldRenderVideo && player && (
            <VideoItemInner
              player={player}
              embed={embed}
              post={post}
              active={active}
              fullBleed={reels}
            />
          )}
          {moderation && (
            <Overlay
              player={player}
              post={postShadow}
              embed={embed}
              active={active}
              scrollGesture={scrollGesture}
              moderation={moderation}
              reels={reels}
            />
          )}
        </>
      )}
    </View>
  )

  return (
    <ReportDialogMetadataContext.Provider key={post.uri}>
      <FeedItemProvider
        value={{
          uri: post.uri,
          authorDid: post.author.did,
          feedContext,
          reqId,
          via: undefined,
        }}>
        {content}
      </FeedItemProvider>
    </ReportDialogMetadataContext.Provider>
  )
}
VideoItem = memo(VideoItem)

function VideoItemInner({
  player,
  embed,
  post,
  active,
  fullBleed,
}: {
  player: VideoPlayer
  embed: app.bsky.embed.video.View
  post: app.bsky.feed.defs.PostView
  active: boolean
  fullBleed?: boolean
}) {
  const {bottom} = useSafeAreaInsets()
  const [isReady, setIsReady] = useState(!IS_ANDROID)
  const [failed, setFailed] = useState(false)
  const reportDialogMetadata =
    ReportDialogMetadataContext.useReportDialogMetadataContext()
  const ax = useAnalytics()
  const playbackStartTrackedRef = useRef(false)
  const [durationTracker] = useState(() => {
    const tracker = createPlaybackDurationTracker({
      enabled: embed.presentation !== 'gif',
      onSegment: segment => {
        ax.metric('video:playback:duration', {
          ...segment,
          postUri: post.uri,
          postAuthorDid: post.author.did,
          context: 'immersiveFeed',
          presentation: embed.presentation === 'gif' ? 'gif' : 'video',
        })
      },
    })
    tracker.setForeground(getCurrentState() === 'active')
    return tracker
  })

  useOnAppStateChange(state => {
    durationTracker.setForeground(state === 'active')
    if (state !== 'active') {
      try {
        player.pause()
      } catch {}
    }
  })

  useEffect(() => {
    durationTracker.setActive(active)
  }, [active, durationTracker])

  // الصوت كان يستمر بعد تجاوز الفيديو: أوقف المشغّل فور خروجه من التفعيل.
  useEffect(() => {
    if (active) return
    try {
      player.pause()
    } catch {}
  }, [active, player])

  useEffect(() => {
    return () => durationTracker.flush('unmounted')
  }, [durationTracker])

  usePlaybackTelemetry({
    player,
    active,
    playlist: embed.playlist,
    presentation: embed.presentation === 'gif' ? 'gif' : 'video',
  })

  // كل فيديو جديد يبدأ مخفيًا حتى أول إطار، مع مهلة أمان تمنع بقاء الشاشة سوداء.
  useEffect(() => {
    setFailed(false)
    if (!IS_ANDROID) return
    setIsReady(false)
    const t = setTimeout(() => setIsReady(true), 2500)
    return () => clearTimeout(t)
  }, [player, embed.playlist])

  useEventListener(player, 'timeUpdate', evt => {
    durationTracker.observeProgress(evt.currentTime)
    if (IS_ANDROID && !isReady && evt.currentTime > 0) {
      setIsReady(true)
    }
    /*
     * Players are pooled and reassigned as the user swipes. Only trust the item
     * that's actually on screen.
     */
    if (
      active &&
      embed.presentation !== 'gif' &&
      reportDialogMetadata &&
      Number.isFinite(evt.currentTime) &&
      evt.currentTime >= 0
    ) {
      reportDialogMetadata.current.videoTimestampSeconds = evt.currentTime
    }
    if (
      active &&
      !playbackStartTrackedRef.current &&
      hasPlaybackStarted(evt.currentTime)
    ) {
      playbackStartTrackedRef.current = true
      ax.metric('video:playback:start', {
        postUri: post.uri,
        postAuthorDid: post.author.did,
        context: 'immersiveFeed',
        presentation: embed.presentation === 'gif' ? 'gif' : 'video',
        autoplay: true,
      })
    }
  })

  useEventListener(player, 'playingChange', evt => {
    durationTracker.setPlaying(evt.isPlaying)
  })

  const retriesRef = useRef(0)

  useEffect(() => {
    retriesRef.current = 0
  }, [embed.playlist])

  useEventListener(player, 'statusChange', evt => {
    if (evt.status === 'error') {
      durationTracker.flush('error')
      /*
       * فشل التحميل كان يترك بطاقة معطّلة حتى يمرّر المستخدم. أعد تحميل
       * المصدر مرتين قبل الاستسلام، ثم أبقِ الصورة المصغّرة بدل شاشة سوداء.
       */
      if (retriesRef.current < 2) {
        retriesRef.current += 1
        const attempt = retriesRef.current
        setTimeout(() => {
          try {
            player.replace(embed.playlist)
            if (active) player.play()
          } catch {}
        }, 400 * attempt)
        return
      }
      setFailed(true)
    }
    if (evt.status === 'readyToPlay') {
      retriesRef.current = 0
      setFailed(false)
      if (IS_ANDROID) setIsReady(true)
    }
  })

  if (failed) {
    // بدل الشاشة السوداء: نعرض صورة المقطع المصغّرة إن وُجدت.
    const poster = embed.thumbnail
    return (
      <View
        style={[
          a.absolute,
          {
            top: 0,
            left: 0,
            right: 0,
            bottom: fullBleed ? 0 : bottom + VIDEO_PLAYER_BOTTOM_INSET,
          },
        ]}>
        {poster ? (
          <Image
            source={{uri: poster}}
            style={{position: 'absolute', top: 0, left: 0, right: 0, bottom: 0}}
            contentFit="cover"
            accessibilityIgnoresInvertColors
          />
        ) : null}
      </View>
    )
  }

  return (
    <VideoView
      accessible={false}
      style={[
        a.absolute,
        {
          top: 0,
          left: 0,
          right: 0,
          bottom: fullBleed ? 0 : bottom + VIDEO_PLAYER_BOTTOM_INSET,
        },
        !isReady && {opacity: 0},
      ]}
      player={player}
      nativeControls={false}
      contentFit={isTallAspectRatio(embed.aspectRatio) ? 'cover' : 'contain'}
      accessibilityIgnoresInvertColors
    />
  )
}

/**
 * Opens a Sentry playback span while this item is the active video. Adjacent
 * players are preloaded by updateVideoState, so record whether the player was
 * already ready at activation to separate load time from swipe latency.
 */
function usePlaybackTelemetry({
  player,
  active,
  playlist,
  presentation,
}: {
  player: VideoPlayer
  active: boolean
  playlist: string
  presentation: 'video' | 'gif'
}) {
  const ax = useAnalytics()
  const telemetryRef = useRef<PlaybackTelemetry | null>(null)

  useEffect(() => {
    if (!active) return
    if (telemetryRef.current == null) {
      telemetryRef.current = createPlaybackTelemetry({
        surface: 'immersiveFeed',
        presentation,
      })
    }
    const telemetry = telemetryRef.current
    const preloaded = player.status === 'readyToPlay'
    telemetry.activated({preloaded})
    if (preloaded) {
      telemetry.ready()
    }
    return () => {
      telemetry.deactivated()
    }
  }, [active, player, presentation])

  useEventListener(player, 'statusChange', evt => {
    if (evt.status === 'readyToPlay') {
      telemetryRef.current?.ready()
    } else if (evt.status === 'error') {
      const message = evt.error?.message ?? 'unknown'
      telemetryRef.current?.error(message)
      /*
       * Adjacent players are preloaded and can error before the user ever
       * swipes to them - only count failures the user actually sees.
       */
      if (active) {
        ax.metric('video:playback:failed', {
          surface: 'immersiveFeed',
          presentation,
          errorClass: 'PlayerError',
          errorMessage: message.slice(0, 256),
          playlist,
        })
      }
    }
  })

  useEventListener(player, 'playingChange', evt => {
    if (evt.isPlaying) {
      telemetryRef.current?.playing()
    }
  })
}

function ModerationOverlay({
  embed,
  onPressShow,
}: {
  embed: app.bsky.embed.video.View
  onPressShow: () => void
}) {
  const {t: l} = useLingui()
  const hider = Hider.useHider()
  const {bottom} = useSafeAreaInsets()

  const onShow = useCallback(() => {
    hider.setIsContentVisible(true)
    onPressShow()
  }, [hider, onPressShow])

  return (
    <View style={[a.absolute, a.inset_0, a.z_20]}>
      <VideoItemPlaceholder blur embed={embed} />
      <View
        style={[
          a.absolute,
          a.inset_0,
          a.z_20,
          a.justify_center,
          a.align_center,
          {backgroundColor: 'rgba(0, 0, 0, 0.8)'},
        ]}>
        <View style={[a.align_center, a.gap_sm]}>
          <Eye width={36} fill="white" />
          <Text style={[a.text_center, a.leading_snug, a.pb_xs]}>
            <Trans>Hidden by your moderation settings.</Trans>
          </Text>
          <Button
            label={l`Show anyway`}
            size="small"
            variant="solid"
            color="secondary_inverted"
            onPress={onShow}>
            <ButtonText>
              <Trans>Show anyway</Trans>
            </ButtonText>
          </Button>
        </View>
        <View
          style={[
            a.absolute,
            a.inset_0,
            a.px_xl,
            a.pt_4xl,
            {
              top: 'auto',
              paddingBottom: bottom,
            },
          ]}>
          <LinearGradient
            colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.4)']}
            style={[a.absolute, a.inset_0]}
          />
          <Divider style={{borderColor: 'white'}} />
          <View>
            <Button
              label={l`View details`}
              onPress={() => {
                hider.showInfoDialog()
              }}
              style={[
                a.w_full,
                {
                  height: 60,
                },
              ]}>
              {({pressed}) => (
                <Text
                  style={[
                    a.text_sm,
                    a.font_semi_bold,
                    a.text_center,
                    {opacity: pressed ? 0.5 : 1},
                  ]}>
                  <Trans>View details</Trans>
                </Text>
              )}
            </Button>
          </View>
        </View>
      </View>
    </View>
  )
}

const reelsButtonStyle = {
  padding: 8,
  backgroundColor: 'transparent',
}
const reelsButtonHoverStyle = {
  backgroundColor: 'rgba(255, 255, 255, 0.14)',
}

function ReelsActions({
  post,
  record,
  richText,
  onReply,
  onShare,
}: {
  post: Shadow<app.bsky.feed.defs.PostView>
  record: app.bsky.feed.post.Main | undefined
  richText: RichTextAPI
  onReply: () => void
  onShare: () => void
}) {
  const t = useTheme()
  const {t: l} = useLingui()
  const requireAuth = useRequireAuth()
  const feedItem = useFeedItemFeedback()
  const [queueLike, queueUnlike] = usePostLikeMutationQueue(
    post,
    feedItem.item?.via,
    feedItem.feedDescriptor,
    'ImmersiveVideo',
  )
  const [queueRepost, queueUnrepost] = usePostRepostMutationQueue(
    post,
    feedItem.item?.via,
    feedItem.feedDescriptor,
    'ImmersiveVideo',
  )
  const formatPostStatCount = useFormatPostStatCount()
  const {isBookmarked, toggleBookmark} = usePostBookmark({
    post,
    logContext: 'ImmersiveVideo',
    entryPoint: 'BookmarkButton',
  })

  const isLiked = Boolean(post.viewer?.like)
  const isReposted = Boolean(post.viewer?.repost)

  return (
    <View style={[a.align_center, a.gap_lg]}>
      <View style={[a.align_center, a.gap_2xs]}>
        <PostControlButton
          testID="reelsLikeBtn"
          label={isLiked ? l`Unlike` : l`Like`}
          onPress={() =>
            requireAuth(() => (isLiked ? void queueUnlike() : void queueLike()))
          }
          style={reelsButtonStyle}
          hoverStyle={reelsButtonHoverStyle}>
          {isLiked ? (
            <HeartFilledIcon width={38} style={{color: t.palette.pink}} />
          ) : (
            <HeartIcon width={38} style={{color: 'white'}} />
          )}
        </PostControlButton>
        <Text style={[a.text_xs, a.font_semi_bold, {color: 'white'}]}>
          {formatPostStatCount(post.likeCount ?? 0)}
        </Text>
      </View>
      <View style={[a.align_center, a.gap_2xs]}>
        <PostControlButton
          testID="reelsReplyBtn"
          label={l`Comment`}
          onPress={onReply}
          style={reelsButtonStyle}
          hoverStyle={reelsButtonHoverStyle}>
          <BubbleIcon width={38} style={{color: 'white'}} />
        </PostControlButton>
        <Text style={[a.text_xs, a.font_semi_bold, {color: 'white'}]}>
          {formatPostStatCount(post.replyCount ?? 0)}
        </Text>
      </View>
      <View style={[a.align_center, a.gap_2xs]}>
        <PostControlButton
          testID="reelsRepostBtn"
          label={isReposted ? l`Undo repost` : l`Repost`}
          onPress={() =>
            requireAuth(() =>
              isReposted ? void queueUnrepost() : void queueRepost(),
            )
          }
          style={reelsButtonStyle}
          hoverStyle={reelsButtonHoverStyle}>
          {isReposted ? (
            <RepostActiveIcon
              width={38}
              style={{color: t.palette.positive_500}}
            />
          ) : (
            <RepostIcon width={38} style={{color: 'white'}} />
          )}
        </PostControlButton>
        <Text style={[a.text_xs, a.font_semi_bold, {color: 'white'}]}>
          {formatPostStatCount(
            (post.repostCount ?? 0) + (post.quoteCount ?? 0),
          )}
        </Text>
      </View>
      <PostControlButton
        testID="reelsBookmarkBtn"
        label={
          isBookmarked ? l`Remove from saved posts` : l`Add to saved posts`
        }
        onPress={() => requireAuth(toggleBookmark)}
        style={reelsButtonStyle}
        hoverStyle={reelsButtonHoverStyle}>
        {isBookmarked ? (
          <BookmarkFilledIcon width={38} style={{color: 'white'}} />
        ) : (
          <BookmarkIcon width={38} style={{color: 'white'}} />
        )}
      </PostControlButton>
      {record && (
        <ShareMenuButton
          testID="reelsShareBtn"
          post={post}
          record={record}
          richText={richText}
          timestamp={postTimestamp(post)}
          onShare={onShare}
          logContext="ImmersiveVideo"
          icon={ShareIcon}
          iconWidth={38}
          iconStyle={{color: 'white'}}
          style={reelsButtonStyle}
          hoverStyle={reelsButtonHoverStyle}
        />
      )}
    </View>
  )
}

function Overlay({
  player,
  post,
  embed,
  active,
  scrollGesture,
  moderation,
  reels = false,
}: {
  player?: VideoPlayer
  post: Shadow<app.bsky.feed.defs.PostView>
  embed: app.bsky.embed.video.View
  active: boolean
  scrollGesture: NativeGesture
  moderation: ModerationDecision
  reels?: boolean
}) {
  const {t: l} = useLingui()
  const t = useTheme()
  const {bottom, top} = useSafeAreaInsets()
  const isRTL = useIsRTL()
  const rtl = isRTL || I18nManager.isRTL
  const isTallVideo = isTallAspectRatio(embed.aspectRatio)
  const {openComposer} = useOpenComposer()
  const {currentAccount} = useSession()
  const navigation = useNavigation<NavigationProp>()
  const feedItem = useFeedItemFeedback()
  const seekingAnimationSV = useSharedValue(0)

  const profile = useProfileShadow(post.author)
  const [queueFollow, queueUnfollow] = useProfileFollowMutationQueue(
    profile,
    'ImmersiveVideo',
  )

  const rkey = new AtUri(post.uri).rkey
  const record = bsky.isType(app.bsky.feed.post, post.record)
    ? post.record
    : undefined
  const richText = new RichTextAPI({
    text: record?.text || '',
    facets: record?.facets,
  })
  const handle = sanitizeDisplayHandle(post.author.handle)

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: 1 - seekingAnimationSV.get(),
  }))

  const onPressShow = useCallback(() => {
    player?.play()
  }, [player])

  const mergedModui = useMemo(() => {
    const modui = moderation.ui('contentView')
    const mediaModui = moderation.ui('contentMedia')
    modui.alerts = [...modui.alerts, ...mediaModui.alerts]
    modui.blurs = [...modui.blurs, ...mediaModui.blurs]
    modui.filters = [...modui.filters, ...mediaModui.filters]
    modui.informs = [...modui.informs, ...mediaModui.informs]
    return modui
  }, [moderation])

  const commentsControl = Dialog.useDialogControl()
  const onOpenComments = useCallback(() => {
    try {
      player?.pause()
    } catch {}
    commentsControl.open()
  }, [commentsControl, player])

  const onPressReply = useCallback(() => {
    openComposer({
      replyTo: {
        uri: post.uri,
        cid: post.cid,
        text: record?.text || '',
        author: post.author,
        embed: post.embed,
        langs: record?.langs,
      },
      logContext: 'PostReply',
    })
  }, [openComposer, post, record])

  const onShare = useCallback(() => {
    feedItem.send('app.bsky.feed.defs#interactionShare')
  }, [feedItem])

  return (
    <Hider.Outer modui={mergedModui}>
      <Hider.Mask>
        <ModerationOverlay embed={embed} onPressShow={onPressShow} />
      </Hider.Mask>
      <Hider.Content>
        {reels ? (
          <View style={[a.absolute, a.inset_0, a.z_20]}>
            <View style={[a.flex_1]}>
              {player && <PlayPauseTapArea player={player} post={post} />}
            </View>
            <LinearGradient
              colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.3)', 'rgba(0,0,0,0.55)']}
              style={[
                a.absolute,
                {
                  left: 0,
                  right: 0,
                  bottom: 0,
                  paddingTop: 40,
                  paddingBottom: bottom + 72,
                  paddingLeft: rtl ? 88 : 16,
                  paddingRight: rtl ? 16 : 88,
                },
              ]}
              pointerEvents="box-none">
              <View
                style={[
                  a.w_full,
                  a.gap_xs,
                  {alignItems: rtl ? 'flex-end' : 'flex-start'},
                ]}>
                <View
                  style={[
                    a.flex_row,
                    a.align_center,
                    a.gap_sm,
                    {flexDirection: rtl ? 'row' : 'row-reverse'},
                  ]}>
                  <UserAvatar
                    avatar={post.author.avatar}
                    size={40}
                    type={post.author.associated?.labeler ? 'labeler' : 'user'}
                  />
                  <View style={{alignItems: rtl ? 'flex-end' : 'flex-start'}}>
                    <Text
                      style={[
                        a.text_lg,
                        a.font_bold,
                        {
                          color: 'white',
                          textShadowColor: 'rgba(0,0,0,0.6)',
                          textShadowRadius: 4,
                        },
                      ]}
                      emoji
                      numberOfLines={1}>
                      {sanitizeDisplayName(
                        post.author.displayName ||
                          sanitizeDisplayHandle(post.author.handle),
                      )}
                    </Text>
                    <Text
                      style={[
                        a.text_sm,
                        {
                          color: 'rgba(255,255,255,0.85)',
                          textShadowColor: 'rgba(0,0,0,0.6)',
                          textShadowRadius: 4,
                        },
                      ]}
                      numberOfLines={1}>
                      {handle}
                    </Text>
                  </View>
                </View>
                {record?.text?.trim() ? (
                  <ExpandableRichTextView
                    value={richText}
                    authorHandle={post.author.handle}
                    collapsedLines={1}
                    textStyle={[
                      a.text_md,
                      {
                        color: 'white',
                        textAlign: rtl ? 'right' : 'left',
                        writingDirection: rtl ? 'rtl' : 'ltr',
                        textShadowColor: 'rgba(0,0,0,0.6)',
                        textShadowRadius: 4,
                      },
                    ]}
                    toggleStyle={{color: 'white'}}
                  />
                ) : null}
                <View style={[a.flex_row, a.align_center, a.gap_xs, a.pt_xs]}>
                  <MusicIcon width={14} style={{color: 'white'}} />
                  <Text style={[a.text_xs, {color: 'white'}]} numberOfLines={1}>
                    <Trans>Original audio</Trans>
                  </Text>
                </View>
              </View>
            </LinearGradient>
            <View
              pointerEvents="box-none"
              style={[
                a.absolute,
                a.z_30,
                {
                  bottom: bottom + 104,
                  [rtl ? 'left' : 'right']: 10,
                },
              ]}>
              <ReelsActions
                post={post}
                record={record}
                richText={richText}
                onReply={onOpenComments}
                onShare={onShare}
              />
            </View>
            <View style={[a.absolute, {left: 0, right: 0, bottom: 0}]}>
              <Scrubber
                active={active}
                player={player}
                seekingAnimationSV={seekingAnimationSV}
                scrollGesture={scrollGesture}
              />
            </View>
          </View>
        ) : (
          <View style={[a.absolute, a.inset_0, a.z_20]}>
            <View style={[a.flex_1]}>
              {player && <PlayPauseTapArea player={player} post={post} />}
            </View>

            {isTallVideo && (
              <LinearGradient
                colors={['rgba(0,0,0,0.72)', 'rgba(0,0,0,0)']}
                pointerEvents="box-none"
                style={[
                  a.absolute,
                  {
                    top: 0,
                    left: 0,
                    right: 0,
                    paddingTop: top + 56,
                    paddingHorizontal: 16,
                    paddingBottom: 28,
                  },
                ]}>
                <View
                  style={[
                    a.w_full,
                    a.flex_row,
                    a.align_center,
                    a.gap_md,
                    {flexDirection: rtl ? 'row' : 'row-reverse'},
                  ]}>
                  <Link
                    label={l`View ${sanitizeDisplayName(
                      post.author.displayName || post.author.handle,
                    )}'s profile`}
                    to={{
                      screen: 'Profile',
                      params: {name: post.author.did},
                    }}
                    style={[a.flex_1, a.flex_row, a.gap_md, a.align_center]}>
                    <UserAvatar
                      type="user"
                      avatar={post.author.avatar}
                      size={36}
                    />
                    <View style={[a.flex_1]}>
                      <Text
                        style={[a.text_md, a.font_bold, {color: 'white'}]}
                        emoji
                        numberOfLines={1}>
                        {sanitizeDisplayName(
                          post.author.displayName || post.author.handle,
                        )}
                      </Text>
                      <Text
                        style={[a.text_sm, {color: 'rgba(255,255,255,0.82)'}]}
                        numberOfLines={1}>
                        {handle}
                      </Text>
                    </View>
                  </Link>
                  {post.author.did !== currentAccount?.did &&
                    !post.author.viewer?.following && (
                      <Button
                        label={
                          profile.viewer?.following
                            ? l`Following ${handle}`
                            : l`Follow ${handle}`
                        }
                        accessibilityHint={
                          profile.viewer?.following ? l`Unfollows the user` : ''
                        }
                        size="small"
                        variant="solid"
                        color="secondary_inverted"
                        onPress={() =>
                          profile.viewer?.following
                            ? void queueUnfollow()
                            : void queueFollow()
                        }>
                        {!!profile.viewer?.following && (
                          <ButtonIcon icon={CheckIcon} />
                        )}
                        <ButtonText>
                          {profile.viewer?.following ? (
                            <Trans>Following</Trans>
                          ) : (
                            <Trans>Follow</Trans>
                          )}
                        </ButtonText>
                      </Button>
                    )}
                </View>
              </LinearGradient>
            )}

            <LinearGradient
              colors={[
                'rgba(0,0,0,0)',
                'rgba(0,0,0,0.7)',
                'rgba(0,0,0,0.95)',
                'rgba(0,0,0,0.95)',
              ]}
              style={[a.w_full, a.pt_md]}>
              <Animated.View style={[a.px_md, animatedStyle]}>
                {!isTallVideo && (
                  <View
                    style={[a.w_full, a.flex_row, a.align_center, a.gap_md]}>
                    <Link
                      label={l`View ${sanitizeDisplayName(
                        post.author.displayName || post.author.handle,
                      )}'s profile`}
                      to={{
                        screen: 'Profile',
                        params: {name: post.author.did},
                      }}
                      style={[a.flex_1, a.flex_row, a.gap_md, a.align_center]}>
                      <UserAvatar
                        type="user"
                        avatar={post.author.avatar}
                        size={32}
                      />
                      <View style={[a.flex_1]}>
                        <Text
                          style={[a.text_md, a.font_bold]}
                          emoji
                          numberOfLines={1}>
                          {sanitizeDisplayName(
                            post.author.displayName || post.author.handle,
                          )}
                        </Text>
                        <Text
                          style={[a.text_sm, t.atoms.text_contrast_high]}
                          numberOfLines={1}>
                          {handle}
                        </Text>
                      </View>
                    </Link>
                    {/* show button based on non-reactive version, so it doesn't hide on press */}
                    {post.author.did !== currentAccount?.did &&
                      !post.author.viewer?.following && (
                        <Button
                          label={
                            profile.viewer?.following
                              ? l`Following ${handle}`
                              : l`Follow ${handle}`
                          }
                          accessibilityHint={
                            profile.viewer?.following
                              ? l`Unfollows the user`
                              : ''
                          }
                          size="small"
                          variant="solid"
                          color="secondary_inverted"
                          style={[a.mb_xs]}
                          onPress={() =>
                            profile.viewer?.following
                              ? void queueUnfollow()
                              : void queueFollow()
                          }>
                          {!!profile.viewer?.following && (
                            <ButtonIcon icon={CheckIcon} />
                          )}
                          <ButtonText>
                            {profile.viewer?.following ? (
                              <Trans>Following</Trans>
                            ) : (
                              <Trans>Follow</Trans>
                            )}
                          </ButtonText>
                        </Button>
                      )}
                  </View>
                )}
                {record?.text?.trim() && (
                  <ExpandableRichTextView
                    value={richText}
                    authorHandle={post.author.handle}
                  />
                )}
                {record && (
                  <View style={[{left: -5}]}>
                    <PostControls
                      richText={richText}
                      post={post}
                      record={record}
                      logContext="FeedItem"
                      forceGoogleTranslate={true}
                      onPressReply={() =>
                        navigation.navigate('PostThread', {
                          name: post.author.did,
                          rkey,
                        })
                      }
                      big
                    />
                  </View>
                )}
              </Animated.View>
              <Scrubber
                active={active}
                player={player}
                seekingAnimationSV={seekingAnimationSV}
                scrollGesture={scrollGesture}>
                <ThreadComposePrompt
                  onPressCompose={onPressReply}
                  style={[a.pt_md, a.pb_sm]}
                />
              </Scrubber>
            </LinearGradient>
          </View>
        )}
        {/*
        {IS_ANDROID && status === 'loading' && (
          <View
            style={[
              a.absolute,
              a.inset_0,
              a.align_center,
              a.justify_center,
              a.z_10,
            ]}
            pointerEvents="none">
            <Loader size="2xl" />
          </View>
        )}
          */}
      </Hider.Content>
      {reels && <ReelsCommentsSheet control={commentsControl} post={post} />}
    </Hider.Outer>
  )
}

function ExpandableRichTextView({
  value,
  authorHandle,
  collapsedLines = 1,
  textStyle,
  toggleStyle,
}: {
  value: RichTextAPI
  authorHandle?: string
  collapsedLines?: number
  textStyle?: StyleProp<TextStyle>
  toggleStyle?: StyleProp<TextStyle>
}) {
  const {height: screenHeight} = useSafeAreaFrame()
  const [expanded, setExpanded] = useState(false)
  const [measuredLines, setMeasuredLines] = useState(0)
  const [measured, setMeasured] = useState(false)
  const {t: l} = useLingui()
  const isRTL = useIsRTL()
  const canExpand = measured && measuredLines > collapsedLines

  const toggleExpanded = useCallback(() => setExpanded(prev => !prev), [])
  // A JS Pressable is cancelled by the reels pan gestures; a native tap is not.
  const toggleTap = useMemo(
    () =>
      Gesture.Tap()
        .maxDistance(12)
        .onEnd((_evt, success) => {
          if (success) scheduleOnRN(toggleExpanded)
        }),
    [toggleExpanded],
  )

  const text = (
    <RichText
      value={value}
      style={[
        a.text_sm,
        a.leading_relaxed,
        isRTL && {textAlign: 'right', writingDirection: 'rtl'},
        textStyle,
      ]}
      authorHandle={authorHandle}
      enableTags
      numberOfLines={expanded ? undefined : collapsedLines}
    />
  )

  return (
    <View style={[a.w_full, a.pt_xs]}>
      {expanded ? (
        <ScrollView
          style={{maxHeight: screenHeight * 0.35}}
          contentContainerStyle={[a.gap_xs]}>
          {text}
        </ScrollView>
      ) : (
        text
      )}
      {!measured && (
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={[a.absolute, {left: 0, right: 0, top: 0, opacity: 0}]}>
          <RichText
            value={value}
            style={[
              a.text_sm,
              a.leading_relaxed,
              isRTL && {textAlign: 'right', writingDirection: 'rtl'},
              textStyle,
            ]}
            authorHandle={authorHandle}
            enableTags
            onTextLayout={evt => {
              setMeasuredLines(evt.nativeEvent.lines.length)
              setMeasured(true)
            }}
          />
        </View>
      )}
      {canExpand && (
        <GestureDetector gesture={toggleTap}>
          <View
            accessible
            accessibilityHint={l`Expands or collapses post text`}
            accessibilityLabel={expanded ? l`Read less` : l`Read more`}
            accessibilityRole="button"
            style={[a.self_start, a.pt_2xs]}>
            <Text
              style={[
                a.text_xs,
                a.font_semi_bold,
                toggleStyle,
                isRTL && {textAlign: 'right'},
              ]}>
              {expanded ? <Trans>Hide</Trans> : <Trans>Show more</Trans>}
            </Text>
          </View>
        </GestureDetector>
      )}
    </View>
  )
}

function VideoItemPlaceholder({
  embed,
  style,
  blur,
  fullBleed,
}: {
  embed: app.bsky.embed.video.View
  style?: ImageStyle
  blur?: boolean
  fullBleed?: boolean
}) {
  const {bottom} = useSafeAreaInsets()
  const src = embed.thumbnail
  let contentFit = isTallAspectRatio(embed.aspectRatio)
    ? ('cover' as const)
    : ('contain' as const)
  if (blur) {
    contentFit = 'cover' as const
  }
  return src ? (
    <Image
      accessibilityIgnoresInvertColors
      source={{uri: src}}
      style={[
        a.absolute,
        blur
          ? a.inset_0
          : {
              top: 0,
              left: 0,
              right: 0,
              bottom: fullBleed ? 0 : bottom + VIDEO_PLAYER_BOTTOM_INSET,
            },
        style,
      ]}
      contentFit={contentFit}
      blurRadius={blur ? 100 : 0}
    />
  ) : null
}

function PlayPauseTapArea({
  player,
  post,
}: {
  player: VideoPlayer
  post: Shadow<app.bsky.feed.defs.PostView>
}) {
  const {t: l} = useLingui()
  const doubleTapRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const haptics = useHaptics()
  // TODO: implement viaRepost -sfn
  const [queueLike] = usePostLikeMutationQueue(
    post,
    undefined,
    undefined,
    'ImmersiveVideo',
  )
  const feedItem = useFeedItemFeedback()
  const {isPlaying} = useEvent(player, 'playingChange', {
    isPlaying: player.playing,
  })
  const isMounted = useRef(false)

  useEffect(() => {
    isMounted.current = true
    return () => {
      isMounted.current = false
    }
  }, [])

  const togglePlayPause = useNonReactiveCallback(() => {
    // gets called after a timeout, so guard against being called after unmount -sfn
    if (!player || !isMounted.current) return
    doubleTapRef.current = null
    try {
      if (player.playing) {
        player.pause()
      } else {
        player.play()
      }
    } catch (err) {
      logger.error('Could not toggle play/pause', {safeMessage: err})
    }
  })

  const onPress = () => {
    if (doubleTapRef.current) {
      clearTimeout(doubleTapRef.current)
      doubleTapRef.current = null
      haptics.tap()
      void queueLike()
      feedItem.send('app.bsky.feed.defs#interactionLike')
    } else {
      doubleTapRef.current = setTimeout(togglePlayPause, 200)
    }
  }

  return (
    <Button
      disabled={!player}
      aria-valuetext={isPlaying ? l`Video is playing` : l`Video is paused`}
      label={l`Video from ${sanitizeDisplayHandle(
        post.author.handle,
      )}. Tap to play or pause the video`}
      accessibilityHint={l`Double tap to like`}
      onPress={onPress}
      style={[a.absolute, a.inset_0, a.z_10]}>
      <View />
    </Button>
  )
}

function EndMessage() {
  const navigation = useNavigation<NavigationProp>()
  const {t: l} = useLingui()
  const t = useTheme()
  return (
    <View
      style={[
        a.w_full,
        a.gap_3xl,
        a.px_lg,
        a.mx_auto,
        a.align_center,
        {maxWidth: 350},
      ]}>
      <View
        style={[
          {height: 100, width: 100},
          a.rounded_full,
          t.atoms.bg_contrast_700,
          a.align_center,
          a.justify_center,
        ]}>
        <LeafIcon width={64} fill="black" />
      </View>
      <View style={[a.w_full, a.gap_md]}>
        <Text style={[a.text_3xl, a.text_center, a.font_bold]}>
          <Trans>That's everything!</Trans>
        </Text>
        <Text
          style={[
            a.text_lg,
            a.text_center,
            t.atoms.text_contrast_high,
            a.leading_snug,
          ]}>
          <Trans>
            You've run out of videos to watch. Maybe it's a good time to take a
            break?
          </Trans>
        </Text>
      </View>
      <Button
        testID="videoFeedGoBackButton"
        onPress={() => {
          if (navigation.canGoBack()) {
            navigation.goBack()
          } else {
            navigation.dispatch(
              getHomeNavigationAction(navigation.getState(), 'navigate'),
            )
          }
        }}
        variant="solid"
        color="secondary_inverted"
        size="small"
        label={l`Go back`}
        accessibilityHint={l`Returns to previous page`}>
        <ButtonIcon icon={ArrowLeftIcon} />
        <ButtonText>
          <Trans>Go back</Trans>
        </ButtonText>
      </Button>
    </View>
  )
}

/*
 * If the video is taller than 9:16
 */
function isTallAspectRatio(
  aspectRatio: app.bsky.embed.video.View['aspectRatio'],
) {
  const videoAspectRatio =
    (aspectRatio?.width ?? 1) / (aspectRatio?.height ?? 1)
  return videoAspectRatio <= 9 / 16
}
