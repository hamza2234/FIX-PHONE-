import {useEffect, useRef, useState} from 'react'
import {
  Animated,
  Easing,
  Linking,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import {useNavigation} from '@react-navigation/native'
import {Image} from 'expo-image'

import {type NavigationProp} from '#/lib/routes/types'
import {atoms as a, useTheme} from '#/alf'
import {Button} from '#/components/Button'
import {PaperPlane_Stroke2_Corner0_Rounded} from '#/components/icons/PaperPlane'
import {getPublicSettings} from './api'
import {palette, PX} from './theme'
import {usePhoneXSession} from './usePhoneX'

function formatDate(ms: number): string {
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}`
}

function planLabel(plan?: string | null): string {
  if (plan === 'trial') return 'تجريبي'
  if (plan === 'manual') return 'يدوي'
  return plan || '—'
}

/** رابط الدعم الذي يضعه المالك في لوحة التحكم، ولا يُفتح إلا إذا كان https. */
function useSupportLink(enabled: boolean): string {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!enabled) return
    let alive = true
    getPublicSettings()
      .then(s => {
        if (alive && /^https:\/\//i.test(s.supportUrl)) setUrl(s.supportUrl)
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [enabled])
  return url
}

/**
 * أيقونة اشتراك صغيرة (ساعة) في الشريط الأعلى.
 * لونها أخضر عند النشاط وأحمر عند الانتهاء، والضغط عليها يفتح التفاصيل.
 */
export function SubscriptionIcon({size = 24}: {size?: number}) {
  const {subscription, hasSession} = usePhoneXSession()
  const [open, setOpen] = useState(false)
  if (!hasSession) return null

  const active = !!subscription?.active
  const color = !subscription ? '#8A8A8A' : active ? PX.ok : PX.danger

  return (
    <>
      <Button
        label="تفاصيل الاشتراك"
        size="small"
        variant="ghost"
        color="secondary"
        shape="round"
        onPress={() => setOpen(true)}
        style={[a.justify_center, a.bg_transparent]}>
        <View
          style={{
            width: size + 14,
            height: size + 14,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          <ClockRing color={color} size={size} />
          <Image
            source={require('../../../assets/phonex/clock.gif')}
            style={{width: size, height: size}}
            contentFit="contain"
            accessibilityIgnoresInvertColors
          />
          {subscription ? (
            <View style={[styles.dot, {backgroundColor: color}]} />
          ) : null}
        </View>
      </Button>
      <SubscriptionDetailsModal visible={open} onClose={() => setOpen(false)} />
    </>
  )
}

/**
 * حلقة رقيقة تدور ببطء حول أيقونة الساعة. الحركة على الخيط الأصلي
 * (useNativeDriver) فلا تكلّف معالج JavaScript شيئًا ولا تُستهلك البطارية.
 */
function ClockRing({color, size}: {color: string; size: number}) {
  const spin = useRef(new Animated.Value(0)).current

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 7000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    )
    loop.start()
    return () => loop.stop()
  }, [spin])

  const rotate = spin.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '360deg'],
  })
  const box = size + 12

  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.ring,
        {
          width: box,
          height: box,
          borderRadius: box / 2,
          borderColor: color + '33',
          transform: [{rotate}],
        },
      ]}>
      <View
        style={[styles.ringDot, {backgroundColor: color, shadowColor: color}]}
      />
    </Animated.View>
  )
}

export function SubscriptionDetailsModal({
  visible,
  onClose,
}: {
  visible: boolean
  onClose: () => void
}) {
  const c = palette(useTheme().name)
  const {width} = useWindowDimensions()
  const {subscription, isOwner} = usePhoneXSession()
  const navigation = useNavigation<NavigationProp>()
  const active = !!subscription?.active
  const color = active ? PX.ok : PX.danger
  const supportUrl = useSupportLink(visible)

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}>
      <Pressable
        style={styles.backdrop}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="إغلاق تفاصيل الاشتراك"
        accessibilityHint="يغلق نافذة تفاصيل الاشتراك">
        <Pressable
          onPress={() => {}}
          accessibilityRole="none"
          style={[
            styles.card,
            {
              backgroundColor: c.surface,
              borderColor: c.surface2,
              width: Math.min(width * 0.88, 380),
            },
          ]}>
          <Text style={[styles.title, {color: c.text}]}>تفاصيل الاشتراك</Text>

          <View
            style={[
              styles.status,
              {borderColor: color, backgroundColor: color + '1A'},
            ]}>
            <Text style={{fontSize: 18}}>{active ? '✅' : '⛔'}</Text>
            <Text style={[styles.statusText, {color}]}>
              {active ? 'مشترك' : 'منتهي'}
            </Text>
          </View>

          <Row c={c} label="الخطة" value={planLabel(subscription?.plan)} />
          <Row
            c={c}
            label="تاريخ الانتهاء"
            value={
              subscription?.expires_at
                ? formatDate(subscription.expires_at)
                : '—'
            }
          />
          <Row
            c={c}
            label="المتبقي"
            value={`${subscription?.days_left ?? 0} يوم`}
          />
          {isOwner ? <Row c={c} label="الصلاحية" value="مالك التطبيق" /> : null}

          {subscription?.reason ? (
            <Text style={[styles.reason, {color: c.dim}]}>
              {subscription.reason}
            </Text>
          ) : null}

          {supportUrl ? (
            <Pressable
              onPress={() => {
                void Linking.openURL(supportUrl).catch(() => {})
              }}
              accessibilityRole="link"
              accessibilityLabel="تواصل مع الدعم لتفعيل"
              accessibilityHint="يفتح حساب المالك للتواصل وتفعيل الاشتراك"
              style={[
                styles.support,
                {borderColor: PX.accent, backgroundColor: PX.accent + '1A'},
              ]}>
              <PaperPlane_Stroke2_Corner0_Rounded
                width={18}
                height={18}
                fill={PX.accent}
              />
              <Text style={[styles.closeText, {color: PX.accent}]}>
                تواصل مع الدعم لتفعيل
              </Text>
            </Pressable>
          ) : null}

          {isOwner ? (
            <Pressable
              onPress={() => {
                onClose()
                navigation.navigate('PhoneXOwner')
              }}
              accessibilityRole="button"
              accessibilityLabel="لوحة المالك"
              accessibilityHint="يفتح لوحة تحكم المالك"
              style={[
                styles.close,
                {borderColor: PX.accent, backgroundColor: PX.accent + '1A'},
              ]}>
              <Text style={[styles.closeText, {color: PX.accent}]}>
                لوحة المالك
              </Text>
            </Pressable>
          ) : null}

          <Pressable
            onPress={onClose}
            style={[styles.close, {borderColor: c.surface2}]}
            accessibilityRole="button"
            accessibilityLabel="إغلاق"
            accessibilityHint="يغلق نافذة تفاصيل الاشتراك">
            <Text style={[styles.closeText, {color: c.text}]}>إغلاق</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  )
}

function Row({
  c,
  label,
  value,
}: {
  c: ReturnType<typeof palette>
  label: string
  value: string
}) {
  return (
    <View style={[styles.row, {borderBottomColor: c.surface2}]}>
      <Text style={[styles.rowLabel, {color: c.dim}]}>{label}</Text>
      <Text style={[styles.rowValue, {color: c.text}]}>{value}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  ring: {
    position: 'absolute',
    borderWidth: 1.5,
    alignItems: 'center',
  },
  ringDot: {
    position: 'absolute',
    top: -2.5,
    width: 5,
    height: 5,
    borderRadius: 3,
    shadowOpacity: 0.9,
    shadowRadius: 4,
    shadowOffset: {width: 0, height: 0},
    elevation: 2,
  },
  dot: {
    position: 'absolute',
    top: 0,
    right: 0,
    width: 7,
    height: 7,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#00000022',
  },
  backdrop: {
    flex: 1,
    backgroundColor: '#00000088',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    borderRadius: PX.r.lg,
    borderWidth: 1,
    padding: 20,
    gap: 10,
  },
  title: {fontSize: 18, fontWeight: '900', textAlign: 'center'},
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1.2,
    borderRadius: PX.r.md,
    paddingVertical: 10,
  },
  statusText: {fontSize: 15, fontWeight: '900'},
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowLabel: {fontSize: 13, fontWeight: '700'},
  rowValue: {fontSize: 13.5, fontWeight: '800'},
  reason: {fontSize: 12.5, textAlign: 'center', lineHeight: 19},
  support: {
    marginTop: 6,
    borderWidth: 1.2,
    borderRadius: PX.r.md,
    paddingVertical: 11,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  close: {
    marginTop: 6,
    borderWidth: 1.2,
    borderRadius: PX.r.md,
    paddingVertical: 11,
    alignItems: 'center',
  },
  closeText: {fontSize: 14, fontWeight: '800'},
})
