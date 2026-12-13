import {Linking, Modal, Pressable, StyleSheet, Text, View} from 'react-native'

import {useTheme} from '#/alf'
import {palette, PX} from './theme'
import {usePhoneXSession} from './usePhoneX'

/**
 * نافذة إجبارية على النسخ الموقوفة من لوحة المالك: لا تُغلق إلا بالتحديث،
 * وزرّها يفتح صفحة التطبيق في Google Play.
 */
export function VersionGate() {
  const c = palette(useTheme().name)
  const {blocked, updateUrl} = usePhoneXSession()
  if (!blocked) return null

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => {}}>
      <View style={styles.backdrop}>
        <View
          style={[
            styles.card,
            {backgroundColor: c.surface, borderColor: c.surface2},
          ]}>
          <View style={[styles.badge, {backgroundColor: PX.danger + '1A'}]}>
            <Text style={styles.badgeIcon}>⬆️</Text>
          </View>
          <Text style={[styles.title, {color: c.text}]}>تحديث مطلوب</Text>
          <Text style={[styles.body, {color: c.dim}]}>
            هذه النسخة من التطبيق توقفت. حدّث التطبيق من Google Play للمتابعة.
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="تحديث الآن"
            accessibilityHint="يفتح صفحة التطبيق في Google Play"
            onPress={() => {
              void Linking.openURL(updateUrl).catch(() => {})
            }}
            style={({pressed}) => [
              styles.btn,
              {backgroundColor: PX.accent, opacity: pressed ? 0.85 : 1},
            ]}>
            <Text style={styles.btnText}>تحديث الآن</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  )
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: '#000000CC',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%',
    maxWidth: 360,
    borderRadius: PX.r.lg,
    borderWidth: 1,
    padding: 22,
    alignItems: 'center',
    gap: 10,
  },
  badge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeIcon: {fontSize: 30},
  title: {fontSize: 19, fontWeight: '900'},
  body: {fontSize: 13.5, lineHeight: 21, textAlign: 'center'},
  btn: {
    marginTop: 8,
    alignSelf: 'stretch',
    borderRadius: PX.r.md,
    paddingVertical: 13,
    alignItems: 'center',
  },
  btnText: {color: '#fff', fontSize: 15, fontWeight: '900'},
})
