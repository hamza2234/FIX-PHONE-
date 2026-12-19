import {useCallback, useState} from 'react'
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import Animated, {useAnimatedStyle} from 'react-native-reanimated'
import {useFocusEffect, useNavigation, useRoute} from '@react-navigation/native'

import {getHomeNavigationAction} from '#/lib/routes/navigation'
import {useIsRTL} from '#/lib/rtl'
import {useDesktopImmersiveScreen} from '#/state/shell/desktop-immersive'
import {useShellLayout} from '#/state/shell/shell-layout'
import {useTheme} from '#/alf'
import {
  ChevronLeft_Stroke2_Corner0_Rounded as ChevronLeftIcon,
  ChevronRight_Stroke2_Corner0_Rounded as ChevronRightIcon,
} from '#/components/icons/Chevron'
import {useAppTheme} from '#/features/phonex/appTheme'
import {phoneXText} from '#/features/phonex/i18n'
import {PX_MAX_CONTENT, usePxLayout} from '#/features/phonex/layout'
import {SubscriptionIcon} from '#/features/phonex/SubscriptionIcon'
import {accentColor, palette, PX} from '#/features/phonex/theme'
import {usePhoneX} from '#/features/phonex/usePhoneX'
import {CompatScreen} from './CompatScreen'
import {SchematicsScreen} from './SchematicsScreen'

type Tab = 'compat' | 'schem'

function formatDate(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}`
}

/**
 * حاوية شاشتي Story: التوافقات والمخططات.
 * الاشتراك يُفحص هنا فقط؛ عند انتهائه تُقفل هاتان الشاشتان
 * وتبقى بقية تطبيق Story (الشبكة الاجتماعية) تعمل كالمعتاد.
 */
export function PhoneXScreen() {
  const c = palette(useTheme().name)
  const T = phoneXText()
  const route = useRoute()
  const paramTab = (route.params as {tab?: Tab} | undefined)?.tab
  const [tab, setTab] = useState<Tab>(paramTab === 'schem' ? 'schem' : 'compat')
  // داخل شركة: نُخفي شريط فون إكس العلوي ومبدّل الشاشتين كي تتسع النتائج.
  const [inDetail, setInDetail] = useState(false)
  const {desktop} = usePxLayout()
  const navigation = useNavigation()
  const isRTL = useIsRTL()
  useDesktopImmersiveScreen()
  const {theme} = useAppTheme()
  const themed = theme.id !== 'default'
  const accent = themed ? theme.accent : accentColor()
  const paramTabSafe: Tab = paramTab === 'schem' ? 'schem' : 'compat'
  /*
   * الشاشتان تابان مستقلان في الشريط السفلي، وكل تاب يحمل تبويبه في معاملات
   * المسار. عند العودة إلى التاب نعيد التبويب إلى أصله، فلا تظهر شاشة
   * التوافقات داخل تاب المخططات بعد تبديل داخلي سابق.
   */
  useFocusEffect(
    useCallback(() => {
      setTab(paramTabSafe)
      setInDetail(false)
    }, [paramTabSafe]),
  )

  return (
    <View style={[styles.root, {backgroundColor: c.bg}]}>
      {!inDetail ? (
        <View style={[styles.header, desktop && styles.headerWide]}>
          {desktop ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={T.back}
              accessibilityHint=""
              onPress={() => navigation.dispatch(getHomeNavigationAction())}
              style={({pressed}) => [
                styles.backBtn,
                {backgroundColor: c.surface2, opacity: pressed ? 0.6 : 1},
              ]}>
              {isRTL ? (
                <ChevronRightIcon size="md" fill={c.text} />
              ) : (
                <ChevronLeftIcon size="md" fill={c.text} />
              )}
            </Pressable>
          ) : null}
          <View style={styles.headerText}>
            <Text
              style={[styles.brand, {color: themed ? theme.accent : c.text}]}>
              {T.brand}
            </Text>
            <Text style={[styles.brandSub, {color: c.dim}]}>{T.subtitle}</Text>
          </View>
          <SubscriptionIcon size={24} />
        </View>
      ) : null}

      {!inDetail ? (
        <View
          style={[
            styles.segment,
            {backgroundColor: c.surface2},
            desktop && styles.segmentWide,
          ]}>
          {(['compat', 'schem'] as Tab[]).map(t => {
            const isActive = tab === t
            return (
              <Pressable
                key={t}
                accessibilityRole="button"
                accessibilityLabel={t === 'compat' ? T.compat : T.schem}
                accessibilityHint="يبدّل بين التوافقات والمخططات"
                accessibilityState={{selected: isActive}}
                onPress={() => setTab(t)}
                style={[styles.segBtn, isActive && {backgroundColor: accent}]}>
                <Text
                  style={[styles.segText, {color: isActive ? '#fff' : c.dim}]}>
                  {t === 'compat' ? T.compat : T.schem}
                </Text>
              </Pressable>
            )
          })}
        </View>
      ) : null}

      <PhoneXTabContent key={tab} tab={tab} onDetailChange={setInDetail} />
    </View>
  )
}

export function PhoneXTabContent({
  tab,
  onDetailChange,
}: {
  tab: Tab
  onDetailChange?: (inDetail: boolean) => void
}) {
  const c = palette(useTheme().name)
  const T = phoneXText()
  const {footerHeight} = useShellLayout()
  const {
    did,
    accessJwt,
    handle,
    hasSession,
    subscription,
    loading,
    error,
    refresh,
    isOwner,
  } = usePhoneX()
  const bodyStyle = useAnimatedStyle(() => ({
    paddingBottom: footerHeight.get(),
  }))

  return (
    <>
      {!hasSession ? (
        <Center color={c.dim} text={T.loginPrompt} />
      ) : loading ? (
        <View style={styles.center}>
          <ActivityIndicator color={accentColor()} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={[styles.stateText, {color: PX.danger}]}>{error}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => refresh()}
            style={({pressed}) => [
              styles.retry,
              {borderColor: accentColor(), opacity: pressed ? 0.7 : 1},
            ]}>
            <Text style={[styles.retryText, {color: accentColor()}]}>
              {T.retry}
            </Text>
          </Pressable>
        </View>
      ) : !subscription?.active ? (
        <View style={styles.center}>
          <View
            style={[
              styles.paywall,
              {backgroundColor: c.surface, borderColor: PX.danger},
            ]}>
            <Text style={[styles.paywallTitle, {color: c.text}]}>
              {T.expiredTitle}
            </Text>
            <Text style={[styles.paywallDays, {color: PX.danger}]}>
              {T.remaining}: {subscription?.days_left ?? 0} {T.day}
            </Text>
            {subscription?.expires_at ? (
              <Text style={[styles.paywallBody, {color: PX.danger}]}>
                {T.expiresOn}: {formatDate(subscription.expires_at)}
              </Text>
            ) : null}
            <Text style={[styles.paywallBody, {color: c.dim}]}>
              {subscription?.reason || T.expiredBody}
            </Text>
            <Text style={[styles.paywallBody, {color: c.dim}]}>
              {T.lockNote}
            </Text>
          </View>
        </View>
      ) : (
        <Animated.View style={[styles.body, bodyStyle]}>
          {tab === 'compat' ? (
            <CompatScreen
              did={did}
              accessJwt={accessJwt}
              isOwner={isOwner}
              onDetailChange={onDetailChange}
            />
          ) : (
            <SchematicsScreen
              did={did}
              accessJwt={accessJwt}
              handle={handle}
              onDetailChange={onDetailChange}
            />
          )}
        </Animated.View>
      )}
    </>
  )
}

function Center({color, text}: {color: string; text: string}) {
  return (
    <View style={styles.center}>
      <Text style={[styles.stateText, {color}]}>{text}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  headerWide: {alignSelf: 'center', width: '100%', maxWidth: PX_MAX_CONTENT},
  segmentWide: {alignSelf: 'center', maxWidth: 520, width: '100%'},
  root: {flex: 1},
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 8,
    gap: 10,
  },
  headerText: {flexShrink: 1, flexGrow: 1},
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brand: {fontSize: 22, fontWeight: '900'},
  brandSub: {fontSize: 12.5, marginTop: 2},
  segment: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginBottom: 6,
    borderRadius: PX.r.md,
    padding: 4,
    gap: 4,
  },
  segBtn: {
    flex: 1,
    borderRadius: PX.r.sm,
    paddingVertical: 9,
    alignItems: 'center',
  },
  segText: {fontSize: 13.5, fontWeight: '800'},
  body: {flex: 1},
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  stateText: {fontSize: 14, textAlign: 'center'},
  retry: {
    marginTop: 14,
    borderWidth: 1.4,
    borderRadius: PX.r.sm,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  retryText: {fontSize: 13, fontWeight: '800'},
  paywall: {
    borderRadius: PX.r.lg,
    borderWidth: 1.5,
    padding: 20,
    alignItems: 'center',
  },
  paywallTitle: {fontSize: 18, fontWeight: '900', marginBottom: 8},
  paywallDays: {fontSize: 15, fontWeight: '800', marginBottom: 6},
  paywallBody: {fontSize: 13.5, textAlign: 'center', lineHeight: 21},
})
