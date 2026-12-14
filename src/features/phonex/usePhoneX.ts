import {useEffect, useRef, useState} from 'react'
import {Platform} from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import {useQuery} from '@tanstack/react-query'

import {useSession} from '#/state/session'
import {
  listBrands,
  listSchemBrands,
  loadInstallId,
  registerInstall,
  type SessionInfo,
  verifySession,
} from './api'
import {clearCompatCache} from './compat-cache'

export const PLAY_STORE_URL =
  'https://play.google.com/store/apps/details?id=com.xapphamza.phonex'

const sessionKey = (did: string) => `phonex_session_${did}`
const memSession: Record<string, SessionInfo> = {}

/**
 * حالة اشتراك الحساب الحالي، مشتركة بين شريط التطبيق الأعلى وشاشة فون إكس
 * عبر كاش React Query نفسه.
 */
export function usePhoneXSession() {
  const {currentAccount, hasSession} = useSession()
  const did = currentAccount?.did ?? ''
  const accessJwt = currentAccount?.accessJwt ?? ''

  // آخر رد محفوظ: يُعرض فورًا ثم يُحدَّث بالشبكة في الخلفية.
  const [cached, setCached] = useState<SessionInfo | undefined>(() =>
    did ? memSession[did] : undefined,
  )

  useEffect(() => {
    if (!did) return
    if (memSession[did]) {
      setCached(memSession[did])
      return
    }
    let alive = true
    AsyncStorage.getItem(sessionKey(did))
      .then(raw => {
        if (!alive || !raw) return
        const info = JSON.parse(raw) as SessionInfo
        memSession[did] = info
        setCached(info)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [did])

  const query = useQuery({
    queryKey: ['phonex-session', did],
    queryFn: async () => {
      const info = await verifySession(did, accessJwt)
      memSession[did] = info
      void AsyncStorage.setItem(sessionKey(did), JSON.stringify(info)).catch(
        () => {},
      )
      return info
    },
    enabled: hasSession && !!did && !!accessJwt,
    staleTime: 60_000,
    placeholderData: cached,
  })

  return {
    did,
    accessJwt,
    handle:
      query.data?.handle ?? cached?.handle ?? currentAccount?.handle ?? '',
    hasSession,
    subscription: query.data?.subscription ?? cached?.subscription ?? null,
    isOwner: !!query.data?.is_owner,
    /** نسخة التطبيق موقوفة من لوحة المالك. */
    blocked: !!query.data?.blocked,
    updateUrl: query.data?.update_url || PLAY_STORE_URL,
    loading: query.isLoading && !query.data,
    error: query.error ? query.error.message : null,
    refresh: query.refetch,
  }
}

export function usePhoneX() {
  const session = usePhoneXSession()
  const {did} = session

  useEffect(() => {
    let alive = true
    ;(async () => {
      try {
        const id = await loadInstallId()
        if (alive) await registerInstall(id, Platform.OS, did || undefined)
      } catch {
        // عدّاد الإحصائيات لا يجب أن يعطّل التطبيق.
      }
    })()
    return () => {
      alive = false
    }
  }, [did])

  const active = !!session.subscription?.active
  useEffect(() => {
    if (!active || !did || !session.accessJwt) return
    // تحميل قوائم الشركات مسبقًا حتى تفتح الشاشتان فورًا.
    void listBrands(did, session.accessJwt).catch(() => {})
    void listSchemBrands(did, session.accessJwt).catch(() => {})
  }, [active, did, session.accessJwt])

  /*
   * التوافقات المنزّلة تبقى على الجهاز بعد انتهاء الاشتراك إن لم نمسحها،
   * فتُمسح لحظة معرفة أن الاشتراك غير نشط أو أن الحساب خرج.
   */
  useEffect(() => {
    if (session.subscription && !session.subscription.active)
      void clearCompatCache()
  }, [session.subscription])

  const wasSignedIn = useRef(false)
  useEffect(() => {
    if (session.hasSession) wasSignedIn.current = true
    else if (wasSignedIn.current) {
      wasSignedIn.current = false
      void clearCompatCache()
    }
  }, [session.hasSession])

  return session
}
