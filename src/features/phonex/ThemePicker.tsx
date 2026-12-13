import {Pressable, StyleSheet, Text, View} from 'react-native'

import {useTheme} from '#/alf'
import {APP_THEMES, useAppTheme} from './appTheme'
import {palette, PX} from './theme'

/**
 * اختيار ثيم التطبيق من الإعدادات. الثيم الافتراضي يبقى كما هو،
 * والثيمان الآخران يغيّران أيقونات التنقل والحركة بين الشاشات.
 */
export function ThemePicker() {
  const c = palette(useTheme().name)
  const {theme, setTheme} = useAppTheme()

  return (
    <View style={styles.wrap}>
      <Text style={[styles.title, {color: c.text}]}>ثيم التطبيق</Text>
      <Text style={[styles.hint, {color: c.dim}]}>
        «فخم» يلبس التطبيق كله ذهبيًا وبنفسجيًا: الخلفيات والنصوص والأزرار
        وأيقونات التنقل. الأيقونات من Tabler (مفتوحة المصدر).
      </Text>
      <View style={styles.row}>
        {APP_THEMES.map(t => {
          const active = theme.id === t.id
          return (
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{selected: active}}
              accessibilityLabel={`ثيم ${t.label}`}
              accessibilityHint={t.hint}
              key={t.id}
              onPress={() => setTheme(t.id)}
              style={({pressed}) => [
                styles.chip,
                {
                  backgroundColor: active ? t.accent + '22' : c.surface,
                  borderColor: active ? t.accent : c.surface2,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}>
              <View style={[styles.swatch, {backgroundColor: t.accent}]} />
              <View style={[styles.swatch, {backgroundColor: t.accent2}]} />
              <Text
                style={[styles.chipText, {color: active ? t.accent : c.text}]}>
                {t.label}
              </Text>
              {active ? (
                <Text style={[styles.check, {color: t.accent}]}>✓</Text>
              ) : null}
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: {paddingHorizontal: 16, paddingVertical: 12, gap: 6},
  title: {fontSize: 15, fontWeight: '800'},
  hint: {fontSize: 12, lineHeight: 18},
  row: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4},
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1.4,
    borderRadius: PX.r.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  swatch: {width: 10, height: 10, borderRadius: 5},
  chipText: {fontSize: 13, fontWeight: '800'},
  check: {fontSize: 13, fontWeight: '900'},
})
