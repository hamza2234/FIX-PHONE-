import {useCallback, useState} from 'react'
import {Image, Pressable, StyleSheet, Text, View} from 'react-native'
import {useSession} from '#/state/session'
import {useLoggedOutViewControls} from '#/state/shell/logged-out'
import {useTheme} from '#/alf'
import {palette, PX} from './theme'

/** أيقونة فون إكس الرسمية كما تظهر على الهاتف. */
export function PhoneXMark({size = 64}: {size?: number}) {
  return (
    <Image
      source={{uri: '/phonex-icon.png'}}
      style={{width: size, height: size, borderRadius: size * 0.24}}
      accessibilityIgnoresInvertColors
    />
  )
}

/**
 * حاجز دخول الويب: التطبيق على الحاسوب لا يفتح على الخلاصة العامة كما في
 * تويتر/بلاوسكاي، بل على بوابة تسجيل الدخول أو إنشاء حساب — مثل الهاتف.
 */
export function WebAuthGate() {
  const {hasSession} = useSession()
  const {requestSwitchToAccount} = useLoggedOutViewControls()
  const c = palette(useTheme().name)
  // الحالة المحفوظة من جلسة سابقة (مثل "استكشف التطبيق") لا تتجاوز البوابة:
  // لا نكشف التطبيق إلا بعد ضغط صريح على أحد الزرّين.
  const [entered, setEntered] = useState(false)

  const goLogin = useCallback(() => {
    setEntered(true)
    requestSwitchToAccount({requestedAccount: 'none'})
  }, [requestSwitchToAccount])
  const goSignup = useCallback(() => {
    setEntered(true)
    requestSwitchToAccount({requestedAccount: 'new'})
  }, [requestSwitchToAccount])

  if (hasSession || entered) return null

  return (
    <View style={[styles.root, {backgroundColor: c.bg}]}>
      <View
        style={[
          styles.card,
          {backgroundColor: c.surface, borderColor: c.surface2},
        ]}>
        <PhoneXMark size={72} />
        <Text style={[styles.brand, {color: c.text}]}>PhoneX</Text>
        <Text style={[styles.sub, {color: c.dim}]}>
          أهلاً بك. سجّل الدخول أو أنشئ حسابًا للمتابعة.
        </Text>

        <Pressable
          accessibilityRole="button"
          onPress={goLogin}
          style={({pressed}) => [
            styles.primary,
            {backgroundColor: PX.accent, opacity: pressed ? 0.85 : 1},
          ]}>
          <Text style={styles.primaryText}>تسجيل الدخول</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={goSignup}
          style={({pressed}) => [
            styles.secondary,
            {
              borderColor: PX.accent,
              opacity: pressed ? 0.7 : 1,
            },
          ]}>
          <Text style={[styles.secondaryText, {color: PX.accent}]}>
            إنشاء حساب جديد
          </Text>
        </Pressable>
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  root: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    zIndex: 999,
  },
  card: {
    width: '100%',
    maxWidth: 440,
    alignItems: 'center',
    gap: 14,
    borderRadius: PX.r.xl,
    borderWidth: 1,
    paddingVertical: 40,
    paddingHorizontal: 32,
  },
  brand: {fontSize: 30, fontWeight: '900', letterSpacing: 0.5},
  sub: {fontSize: 14, textAlign: 'center', lineHeight: 22},
  primary: {
    marginTop: 8,
    width: '100%',
    borderRadius: PX.r.md,
    paddingVertical: 14,
    alignItems: 'center',
  },
  primaryText: {color: '#fff', fontSize: 16, fontWeight: '800'},
  secondary: {
    width: '100%',
    borderRadius: PX.r.md,
    borderWidth: 1.4,
    paddingVertical: 13,
    alignItems: 'center',
  },
  secondaryText: {fontSize: 15, fontWeight: '800'},
})
