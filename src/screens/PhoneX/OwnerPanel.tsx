import {useCallback, useEffect, useState} from 'react'
import {
  ActivityIndicator,
  Alert,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native'
import {Image} from 'expo-image'
import {launchImageLibraryAsync} from 'expo-image-picker'

import {useTheme} from '#/alf'
import {
  type Announcement,
  banUser,
  BASE,
  blockScreens,
  claimOwner,
  createAnnouncement,
  deleteAnnouncement,
  getOwnerSettings,
  getOwnerStats,
  grantHandle,
  ownerAnnouncements,
  ownerAttacks,
  type OwnerBan,
  type OwnerEvent,
  type OwnerLookup,
  ownerLookup,
  ownerRecent,
  type OwnerSettings,
  type OwnerStats,
  type OwnerUser,
  type GiftScope,
  grantAll,
  revokeHandle,
  resetDevice,
  saveOwnerSettings,
  unbanUser,
} from '#/features/phonex/api'
import {APP_VERSION} from '#/env'
import {palette, PX} from '#/features/phonex/theme'

const TABS = [
  'نظرة عامة',
  'الهدايا',
  'الإعلانات',
  'الحسابات',
  'الإصدارات',
  'الأحداث',
  'الهجمات',
] as const
type Tab = (typeof TABS)[number]

const TAB_ICONS: Record<Tab, string> = {
  'نظرة عامة': '📊',
  الهدايا: '🎁',
  الإعلانات: '📣',
  الحسابات: '👥',
  الإصدارات: '📱',
  الأحداث: '🕒',
  الهجمات: '🛡️',
}

const KIND_LABEL: Record<string, string> = {
  grant: 'منح اشتراك',
  revoke: 'إلغاء اشتراك',
  ban: 'حظر',
  unban: 'فك حظر',
  'device-bind': 'ربط جهاز',
  'device-mismatch': 'جهاز مختلف',
  'device-reset': 'إعادة ضبط الجهاز',
  tamper: 'تلاعب',
  settings: 'تغيير إعدادات',
  'screens-block': 'حظر الشاشتين',
  'screens-unblock': 'فك حظر الشاشتين',
}

function deviceLabel(bound?: boolean, at?: number, hint?: string): string {
  if (!bound) return 'الجهاز غير مربوط — سيُربط عند أول فتح'
  const t = Number(at || 0)
  const suffix = hint ? ` ${hint}` : ''
  if (!t) return `مربوط على جهاز${suffix}`
  const mins = Math.max(0, Math.round((Date.now() - t) / 60000))
  const ago =
    mins < 60
      ? `${mins} دقيقة`
      : mins < 1440
        ? `${Math.round(mins / 60)} ساعة`
        : `${Math.round(mins / 1440)} يوم`
  return `مربوط على جهاز${suffix} · منذ ${ago}`
}

function formatDate(ms: number): string {
  if (!ms) return '—'
  const d = new Date(ms)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}/${p(d.getMonth() + 1)}/${p(d.getDate())}`
}

function ago(ms: number): string {
  const s = Math.max(0, Math.floor((Date.now() - ms) / 1000))
  if (s < 60) return 'الآن'
  const m = Math.floor(s / 60)
  if (m < 60) return `قبل ${m} د`
  const h = Math.floor(m / 60)
  if (h < 24) return `قبل ${h} س`
  const d = Math.floor(h / 24)
  if (d < 30) return `قبل ${d} يوم`
  return formatDate(ms)
}

export function OwnerPanel({
  did,
  accessJwt,
  isOwner,
  onClaimed,
}: {
  did: string
  accessJwt: string
  isOwner: boolean
  onClaimed: () => void
}) {
  const c = palette(useTheme().name)
  const {width: winWidth} = useWindowDimensions()
  const cols = winWidth >= 760 ? 4 : winWidth >= 460 ? 3 : 2
  const statWidth = Math.floor(
    (Math.min(winWidth, 900) - 32 - (cols - 1) * 10) / cols,
  )
  const [ownerKey, setOwnerKey] = useState('')
  const [tab, setTab] = useState<Tab>('نظرة عامة')
  const [stats, setStats] = useState<OwnerStats | null>(null)
  const [settings, setSettings] = useState<OwnerSettings | null>(null)
  const [supportInput, setSupportInput] = useState('')
  const [versionInput, setVersionInput] = useState('')
  const [users, setUsers] = useState<OwnerUser[]>([])
  const [events, setEvents] = useState<OwnerEvent[]>([])
  const [bans, setBans] = useState<OwnerBan[]>([])
  const [attackEvents, setAttackEvents] = useState<OwnerEvent[]>([])
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  // إجراء بطاقة مستخدم واحد: يعطّل أزرارها وحدها ويعرض نتيجته داخلها.
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [notice, setNotice] = useState<{
    key: string
    ok: boolean
    text: string
  } | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<OwnerLookup | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [days, setDays] = useState('30')
  const [giftDays, setGiftDays] = useState('7')
  const [giftScope, setGiftScope] = useState<GiftScope>('all')
  const [giftBusy, setGiftBusy] = useState(false)
  const [giftConfirm, setGiftConfirm] = useState(false)
  const [giftNotice, setGiftNotice] = useState<{
    ok: boolean
    text: string
  } | null>(null)
  const [ads, setAds] = useState<Announcement[]>([])
  const [adTitle, setAdTitle] = useState('')
  const [adSubtitle, setAdSubtitle] = useState('')
  const [adLink, setAdLink] = useState('')
  const [adImage, setAdImage] = useState<{
    b64: string
    ext: string
  } | null>(null)

  const loadAll = useCallback(async () => {
    setLoading(true)
    setMsg(null)
    try {
      const [s, st, rec, atk, adList] = await Promise.all([
        getOwnerStats(did, accessJwt, ownerKey || undefined),
        getOwnerSettings(did, accessJwt, ownerKey || undefined),
        ownerRecent(did, accessJwt, 10, ownerKey || undefined),
        ownerAttacks(did, accessJwt, 20, ownerKey || undefined),
        ownerAnnouncements(did, accessJwt, ownerKey || undefined),
      ])
      setStats(s)
      setSettings(st)
      setAds(adList)
      setSupportInput(st.supportUrl || '')
      setUsers(rec.users || [])
      setEvents(rec.events || [])
      setAttackEvents(atk.events || [])
      setBans(atk.bans || [])
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : 'تعذّر تحميل اللوحة')
    } finally {
      setLoading(false)
    }
  }, [did, accessJwt, ownerKey])

  useEffect(() => {
    if (isOwner) void loadAll()
  }, [isOwner, loadAll])

  const giftScopeLabel =
    giftScope === 'all'
      ? 'كل الحسابات'
      : giftScope === 'active'
        ? 'الحسابات النشطة'
        : 'الحسابات المنتهية'

  const runGift = async (dry: boolean) => {
    const n = Math.floor(Number(giftDays) || 0)
    if (n < 1 || n > 365) {
      setGiftNotice({ok: false, text: 'اكتب عددًا صحيحًا بين 1 و 365 يومًا'})
      return
    }
    setGiftBusy(true)
    setGiftNotice(null)
    try {
      const r = await grantAll(
        did,
        accessJwt,
        n,
        giftScope,
        {dryRun: dry},
        ownerKey || undefined,
      )
      if (dry) {
        setGiftNotice({
          ok: true,
          text: `${r.affected} حسابًا سيستلم ${n} يومًا — ${giftScopeLabel}`,
        })
      } else {
        setGiftNotice({
          ok: true,
          text: `تم إهداء ${n} يومًا إلى ${r.affected} حسابًا — ${giftScopeLabel}`,
        })
        setGiftConfirm(false)
        void loadAll()
      }
    } catch (e: unknown) {
      setGiftNotice({
        ok: false,
        text: e instanceof Error ? e.message : 'تعذّر التنفيذ',
      })
    } finally {
      setGiftBusy(false)
    }
  }

  const claim = async () => {
    setBusy(true)
    setMsg(null)
    try {
      await claimOwner(did, accessJwt, ownerKey.trim())
      onClaimed()
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : 'تعذّر التفعيل')
    } finally {
      setBusy(false)
    }
  }

  const act = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true)
    setMsg(null)
    try {
      await fn()
      setMsg(ok)
      await loadAll()
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : 'تعذّر التنفيذ')
    } finally {
      setBusy(false)
    }
  }

  /**
   * كل زر داخل بطاقة مستخدم يبلّغ عن نفسه: دوران أثناء التنفيذ، ثم رسالة
   * نجاح أو خطأ داخل البطاقة نفسها، فيعرف المالك أن الضغط عمل فعلًا.
   */
  const actCard = async (key: string, fn: () => Promise<string>) => {
    setBusyKey(key)
    setNotice(null)
    setMsg(null)
    try {
      const text = await fn()
      setNotice({key, ok: true, text})
      await loadAll()
    } catch (e: unknown) {
      setNotice({
        key,
        ok: false,
        text: e instanceof Error ? e.message : 'تعذّر التنفيذ',
      })
    } finally {
      setBusyKey(null)
    }
  }

  const lookup = async () => {
    const q = query.trim()
    if (!q) return
    setBusy(true)
    setMsg(null)
    try {
      const r = await ownerLookup(did, accessJwt, q, ownerKey || undefined)
      setFound(r)
      setSelected(r.did)
    } catch (e: unknown) {
      setFound(null)
      setMsg(e instanceof Error ? e.message : 'لا يوجد حساب')
    } finally {
      setBusy(false)
    }
  }

  /** صورة الإعلان تُقرأ كـ base64 وتُرفع للخادم الذي يخزّنها في R2. */
  const pickAdImage = async () => {
    try {
      const res = await launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.85,
        base64: true,
        allowsMultipleSelection: false,
      })
      const asset = res.assets?.[0]
      if (res.canceled || !asset?.base64) return
      const ext = (asset.mimeType?.split('/')[1] || 'png').toLowerCase()
      if (!['png', 'jpeg', 'jpg', 'webp', 'gif'].includes(ext)) {
        setMsg('صيغة الصورة غير مدعومة — استخدم JPG أو PNG')
        return
      }
      // حد الخادم 2MB على البايتات؛ base64 يضخّم الحجم نحو 1.37x.
      if (asset.base64.length > 2_700_000) {
        setMsg('الصورة كبيرة — اختر صورة أصغر من 2MB')
        return
      }
      setAdImage({b64: asset.base64, ext})
    } catch (e: unknown) {
      setMsg(e instanceof Error ? e.message : 'تعذّر اختيار الصورة')
    }
  }

  const publishAd = async () => {
    const title = adTitle.trim()
    if (!title) {
      setMsg('عنوان الإعلان مطلوب')
      return
    }
    await act(async () => {
      await createAnnouncement(
        did,
        accessJwt,
        {
          title,
          subtitle: adSubtitle.trim(),
          linkUrl: adLink.trim(),
          imageB64: adImage?.b64,
          imageExt: adImage?.ext,
        },
        ownerKey || undefined,
      )
      setAdTitle('')
      setAdSubtitle('')
      setAdLink('')
      setAdImage(null)
    }, 'تم نشر الإعلان')
  }

  if (!isOwner) {
    return (
      <ScrollView
        style={{backgroundColor: c.bg}}
        contentContainerStyle={styles.content}>
        <View
          style={[
            styles.card,
            {backgroundColor: c.surface, borderColor: c.surface2},
          ]}>
          <Text style={[styles.title, {color: c.text}]}>
            تفعيل صلاحية المالك
          </Text>
          <Text style={[styles.hint, {color: c.dim}]}>
            أدخل مفتاح المالك لمرة واحدة لربط هذا الحساب بالمالك.
          </Text>
          <TextInput
            accessibilityLabel="مفتاح المالك"
            accessibilityHint="مفتاح سري يُدخل مرة واحدة لتفعيل الصلاحية"
            value={ownerKey}
            onChangeText={setOwnerKey}
            placeholder="مفتاح المالك"
            placeholderTextColor={c.dim}
            secureTextEntry
            style={[styles.input, {backgroundColor: c.surface2, color: c.text}]}
          />
          <Pressable
            accessibilityRole="button"
            onPress={claim}
            disabled={busy}
            style={({pressed}) => [
              styles.btn,
              {
                backgroundColor: PX.accent,
                opacity: busy ? 0.6 : pressed ? 0.85 : 1,
              },
            ]}>
            {busy ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text style={styles.btnText}>تفعيل</Text>
            )}
          </Pressable>
          {msg ? (
            <Text style={[styles.msg, {color: PX.accent}]}>{msg}</Text>
          ) : null}
        </View>
      </ScrollView>
    )
  }

  const blockVersion = () => {
    const v = versionInput.trim()
    if (!v || !settings) return
    if (settings.blockedVersions.includes(v)) {
      setMsg('هذا الإصدار موقوف بالفعل')
      return
    }
    void act(async () => {
      await saveOwnerSettings(
        did,
        accessJwt,
        {blockedVersions: [...settings.blockedVersions, v]},
        ownerKey || undefined,
      )
      setVersionInput('')
    }, `تم إيقاف الإصدار ${v}`)
  }

  const unblockVersion = (v: string) => {
    if (!settings) return
    void act(async () => {
      await saveOwnerSettings(
        did,
        accessJwt,
        {blockedVersions: settings.blockedVersions.filter(x => x !== v)},
        ownerKey || undefined,
      )
    }, `تم إلغاء إيقاف الإصدار ${v}`)
  }

  const toggle = (key: 'compatLocked' | 'schematicsLocked' | 'freeAccess') => {
    if (!settings) return
    void act(
      () =>
        saveOwnerSettings(
          did,
          accessJwt,
          {[key]: !settings[key]},
          ownerKey || undefined,
        ),
      'تم التحديث',
    )
  }

  return (
    <ScrollView
      style={{backgroundColor: c.bg}}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={loading}
          onRefresh={loadAll}
          tintColor={PX.accent}
        />
      }>
      <View
        style={[
          styles.hero,
          {backgroundColor: c.surface, borderColor: c.surface2},
        ]}>
        <View style={{flex: 1, gap: 2}}>
          <Text style={[styles.heroTitle, {color: c.text}]}>لوحة المالك</Text>
          <Text style={[styles.hint, {color: c.dim}]}>
            الإصدار الحالي {APP_VERSION}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="تحديث البيانات"
          accessibilityHint="يعيد تحميل كل بيانات اللوحة"
          onPress={loadAll}
          style={({pressed}) => [
            styles.heroBtn,
            {
              borderColor: c.surface2,
              backgroundColor: c.surface2,
              opacity: pressed ? 0.7 : 1,
            },
          ]}>
          <Text style={{fontSize: 16}}>🔄</Text>
        </Pressable>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.tabs}>
        {TABS.map(t => {
          const active = tab === t
          return (
            <Pressable
              accessibilityRole="button"
              key={t}
              onPress={() => setTab(t)}
              style={[
                styles.tab,
                {
                  backgroundColor: active ? PX.accent : c.surface,
                  borderColor: active ? PX.accent : c.surface2,
                },
                active && styles.tabActive,
              ]}>
              <Text style={{fontSize: 13}}>{TAB_ICONS[t]}</Text>
              <Text style={[styles.tabText, {color: active ? '#fff' : c.dim}]}>
                {t}
              </Text>
            </Pressable>
          )
        })}
      </ScrollView>

      {msg ? <Text style={[styles.msg, {color: PX.accent}]}>{msg}</Text> : null}

      {tab === 'نظرة عامة' ? (
        <>
          <View style={styles.grid}>
            <Stat
              width={statWidth}
              c={c}
              icon="📥"
              color={PX.accent}
              label="التثبيتات"
              value={stats?.installs}
            />
            <Stat
              width={statWidth}
              c={c}
              icon="👥"
              color={PX.cyan}
              label="المستخدمون"
              value={stats?.users}
            />
            <Stat
              width={statWidth}
              c={c}
              icon="✅"
              color={PX.ok}
              label="نشطون"
              value={stats?.subscribers}
            />
            <Stat
              width={statWidth}
              c={c}
              icon="⏳"
              color={PX.danger}
              label="منتهية"
              value={stats?.expired}
            />
            <Stat
              width={statWidth}
              c={c}
              icon="🎁"
              color={PX.gold}
              label="تجربة"
              value={stats?.trial}
            />
            <Stat
              width={statWidth}
              c={c}
              icon="📅"
              color={PX.accent2}
              label="تثبيتات اليوم"
              value={stats?.today_installs}
            />
            <Stat
              width={statWidth}
              c={c}
              icon="🔎"
              color={PX.cyan}
              label="توافقات اليوم"
              value={stats?.compat_today}
            />
            <Stat
              width={statWidth}
              c={c}
              icon="🗂️"
              color={PX.gold}
              label="مخططات اليوم"
              value={stats?.schem_today}
            />
          </View>

          {settings ? (
            <View
              style={[
                styles.card,
                {backgroundColor: c.surface, borderColor: c.surface2},
              ]}>
              <Text style={[styles.section, {color: c.text}]}>
                التحكم بالشاشتين
              </Text>
              <SwitchRow
                c={c}
                label="قفل شاشة التوافقات"
                on={settings.compatLocked}
                onPress={() => toggle('compatLocked')}
              />
              <SwitchRow
                c={c}
                label="قفل شاشة المخططات"
                on={settings.schematicsLocked}
                onPress={() => toggle('schematicsLocked')}
              />
              <SwitchRow
                c={c}
                label="فتح مجاني للجميع"
                on={settings.freeAccess}
                onPress={() => toggle('freeAccess')}
              />
              <Text style={[styles.hint, {color: c.dim}]}>
                الحد اليومي: توافقات {settings.compatPerDay} · مخططات{' '}
                {settings.schemPerDay}
              </Text>

              <Text style={[styles.hint, {color: c.text, marginTop: 10}]}>
                أيام التجربة المجانية (0 = بلا تجربة)
              </Text>
              <DayStepper
                c={c}
                value={settings.trialDays}
                disabled={busy}
                onChange={n =>
                  void act(
                    () =>
                      saveOwnerSettings(
                        did,
                        accessJwt,
                        {trialDays: n},
                        ownerKey || undefined,
                      ),
                    n === 0
                      ? 'تم إيقاف التجربة المجانية'
                      : `أيام التجربة الآن ${n}`,
                  )
                }
              />

              <Text style={[styles.hint, {color: c.text, marginTop: 10}]}>
                رابط الدعم (يُحوَّل إليه كل من يضغط «تواصل مع الدعم»)
              </Text>
              <View style={styles.row}>
                <TextInput
                  accessibilityLabel="رابط الدعم"
                  accessibilityHint="رابط واتساب أو تلغرام يُفتح من زر التواصل"
                  value={supportInput}
                  onChangeText={setSupportInput}
                  placeholder="https://wa.me/... أو t.me/..."
                  placeholderTextColor={c.dim}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={[
                    styles.input,
                    {backgroundColor: c.surface2, color: c.text},
                  ]}
                />
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    act(
                      () =>
                        saveOwnerSettings(
                          did,
                          accessJwt,
                          {supportUrl: supportInput.trim()},
                          ownerKey || undefined,
                        ),
                      'تم حفظ رابط الدعم',
                    )
                  }
                  style={({pressed}) => [
                    styles.btn,
                    {backgroundColor: PX.accent, opacity: pressed ? 0.85 : 1},
                  ]}>
                  <Text style={styles.btnText}>حفظ</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          <Text style={[styles.section, {color: c.text}]}>آخر الأحداث</Text>
          {events.slice(0, 5).map(e => (
            <EventRow key={e.id} c={c} e={e} />
          ))}
        </>
      ) : null}

      {tab === 'الهدايا' ? (
        <>
          <View
            style={[
              styles.card,
              {backgroundColor: c.surface, borderColor: c.surface2},
            ]}>
            <Text style={[styles.section, {color: c.text}]}>
              إهداء أيام للجميع
            </Text>
            <Text style={[styles.hint, {color: c.dim}]}>
              يضيف المدة لكل الحسابات المسجّلة بضغطة واحدة. من بقي له اشتراك
              تُضاف المدة إلى تاريخ انتهائه، ومن انتهى يبدأ من الآن — فلا يخسر
              أحد ما تبقّى له.
            </Text>

            <Text style={[styles.hint, {color: c.dim, marginTop: 10}]}>
              عدد الأيام
            </Text>
            <View style={styles.row}>
              {[3, 7, 14, 30].map(n => {
                const active = giftDays === String(n)
                return (
                  <Pressable
                    accessibilityRole="button"
                    key={n}
                    onPress={() => {
                      setGiftDays(String(n))
                      setGiftConfirm(false)
                    }}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? PX.accent : c.surface2,
                        borderColor: active ? PX.accent : c.surface2,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.chipText,
                        {color: active ? '#fff' : c.dim},
                      ]}>
                      {n}
                    </Text>
                  </Pressable>
                )
              })}
              <TextInput
                accessibilityLabel="عدد أيام الهدية"
                value={giftDays}
                onChangeText={v => {
                  setGiftDays(v.replace(/[^0-9]/g, ''))
                  setGiftConfirm(false)
                }}
                keyboardType="number-pad"
                maxLength={3}
                style={[
                  styles.input,
                  {backgroundColor: c.surface2, color: c.text},
                ]}
              />
            </View>

            <Text style={[styles.hint, {color: c.dim, marginTop: 10}]}>
              المستهدفون
            </Text>
            <View style={styles.row}>
              {(
                [
                  ['all', 'الكل'],
                  ['active', 'النشطون'],
                  ['expired', 'المنتهون'],
                ] as const
              ).map(([value, label]) => {
                const active = giftScope === value
                return (
                  <Pressable
                    accessibilityRole="button"
                    key={value}
                    onPress={() => {
                      setGiftScope(value)
                      setGiftConfirm(false)
                    }}
                    style={[
                      styles.chip,
                      {
                        backgroundColor: active ? PX.accent : c.surface2,
                        borderColor: active ? PX.accent : c.surface2,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.chipText,
                        {color: active ? '#fff' : c.dim},
                      ]}>
                      {label}
                    </Text>
                  </Pressable>
                )
              })}
            </View>

            <View style={[styles.row, {marginTop: 14}]}>
              <Pressable
                accessibilityRole="button"
                onPress={() => void runGift(true)}
                disabled={giftBusy}
                style={[
                  styles.smallBtn,
                  {backgroundColor: c.surface2, opacity: giftBusy ? 0.6 : 1},
                ]}>
                <Text style={[styles.btnText, {color: c.text}]}>معاينة</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  if (!giftConfirm) {
                    setGiftConfirm(true)
                    setGiftNotice({
                      ok: true,
                      text: `اضغط «تأكيد» لإضافة ${giftDays} يومًا إلى ${giftScopeLabel}`,
                    })
                    return
                  }
                  void runGift(false)
                }}
                disabled={giftBusy}
                style={[
                  styles.smallBtn,
                  {
                    backgroundColor: giftConfirm ? '#d9534f' : PX.accent,
                    opacity: giftBusy ? 0.6 : 1,
                  },
                ]}>
                {giftBusy ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.btnText}>
                    {giftConfirm ? 'تأكيد' : 'تنفيذ الهدية'}
                  </Text>
                )}
              </Pressable>
            </View>

            {giftNotice ? (
              <Text
                style={[
                  styles.msg,
                  {color: giftNotice.ok ? PX.accent : '#d9534f'},
                ]}>
                {giftNotice.text}
              </Text>
            ) : null}
          </View>

          <Text style={[styles.section, {color: c.text}]}>حالة الحسابات</Text>
          <View style={styles.grid}>
            <Stat
              c={c}
              width={statWidth}
              icon="👥"
              color={PX.cyan}
              label="كل الحسابات"
              value={stats?.users}
            />
            <Stat
              c={c}
              width={statWidth}
              icon="✅"
              color={PX.ok}
              label="مشتركون نشطون"
              value={stats?.subscribers}
            />
            <Stat
              c={c}
              width={statWidth}
              icon="⛔"
              color={PX.danger}
              label="منتهون"
              value={stats?.expired}
            />
            <Stat
              c={c}
              width={statWidth}
              icon="🎁"
              color={PX.accent}
              label="تجربة"
              value={stats?.trial}
            />
          </View>
        </>
      ) : null}

      {tab === 'الإعلانات' ? (
        <>
          <View
            style={[
              styles.card,
              {backgroundColor: c.surface, borderColor: c.surface2},
            ]}>
            <Text style={[styles.section, {color: c.text}]}>إعلان جديد</Text>
            <Text style={[styles.hint, {color: c.dim}]}>
              يظهر أعلى شاشة التوافقات لكل المستخدمين، بصورة كاملة بلا قصّ.
            </Text>

            <Pressable
              accessibilityRole="button"
              onPress={() => void pickAdImage()}
              disabled={busy}
              style={[
                styles.adPicker,
                {backgroundColor: c.surface2, borderColor: c.dim + '44'},
              ]}>
              {adImage ? (
                <Image
                  source={{
                    uri: `data:image/${adImage.ext};base64,${adImage.b64}`,
                  }}
                  style={styles.adPreview}
                  contentFit="contain"
                />
              ) : (
                <Text style={[styles.hint, {color: c.dim}]}>
                  اختر صورة الإعلان (اختياري)
                </Text>
              )}
            </Pressable>

            <TextInput
              accessibilityLabel="عنوان الإعلان"
              accessibilityHint="العنوان الظاهر أعلى شاشة التوافقات"
              value={adTitle}
              onChangeText={setAdTitle}
              placeholder="عنوان الإعلان"
              placeholderTextColor={c.dim}
              style={[
                styles.input,
                {backgroundColor: c.surface2, color: c.text},
              ]}
            />
            <TextInput
              accessibilityLabel="وصف الإعلان"
              accessibilityHint="سطر توضيحي قصير تحت العنوان"
              value={adSubtitle}
              onChangeText={setAdSubtitle}
              placeholder="وصف قصير"
              placeholderTextColor={c.dim}
              style={[
                styles.input,
                {backgroundColor: c.surface2, color: c.text},
              ]}
            />
            <TextInput
              accessibilityLabel="رابط الإعلان"
              accessibilityHint="يُفتح عند ضغط المستخدم على الإعلان"
              value={adLink}
              onChangeText={setAdLink}
              placeholder="https://… (اختياري)"
              placeholderTextColor={c.dim}
              autoCapitalize="none"
              autoCorrect={false}
              style={[
                styles.input,
                {backgroundColor: c.surface2, color: c.text},
              ]}
            />
            <Pressable
              accessibilityRole="button"
              onPress={publishAd}
              disabled={busy}
              style={({pressed}) => [
                styles.btn,
                {
                  backgroundColor: PX.accent,
                  opacity: busy ? 0.6 : pressed ? 0.85 : 1,
                },
              ]}>
              {busy ? (
                <ActivityIndicator color="#fff" />
              ) : (
                <Text style={styles.btnText}>نشر الإعلان</Text>
              )}
            </Pressable>
          </View>

          <Text style={[styles.section, {color: c.text}]}>
            الإعلانات المنشورة ({ads.length})
          </Text>
          {ads.length === 0 ? (
            <Text style={[styles.hint, {color: c.dim}]}>
              لا توجد إعلانات بعد.
            </Text>
          ) : (
            ads.map(ad => (
              <View
                key={ad.id}
                style={[
                  styles.card,
                  {backgroundColor: c.surface, borderColor: c.surface2},
                ]}>
                <View style={styles.row}>
                  {ad.imageUrl ? (
                    <Image
                      source={{uri: absoluteUrl(ad.imageUrl)}}
                      style={styles.adThumb}
                      contentFit="cover"
                    />
                  ) : (
                    <View
                      style={[styles.adThumb, {backgroundColor: c.surface2}]}
                    />
                  )}
                  <View style={{flex: 1}}>
                    <Text style={[styles.rowTitle, {color: c.text}]}>
                      {ad.title}
                    </Text>
                    {ad.subtitle ? (
                      <Text
                        style={[styles.hint, {color: c.dim}]}
                        numberOfLines={2}>
                        {ad.subtitle}
                      </Text>
                    ) : null}
                  </View>
                </View>
                <Pressable
                  accessibilityRole="button"
                  onPress={() =>
                    act(
                      () =>
                        deleteAnnouncement(
                          did,
                          accessJwt,
                          ad.id,
                          ownerKey || undefined,
                        ),
                      'تم حذف الإعلان',
                    )
                  }
                  disabled={busy}
                  style={({pressed}) => [
                    styles.btn,
                    {
                      backgroundColor: PX.danger + '22',
                      borderWidth: 1,
                      borderColor: PX.danger,
                      opacity: pressed ? 0.85 : 1,
                    },
                  ]}>
                  <Text style={[styles.btnText, {color: PX.danger}]}>حذف</Text>
                </Pressable>
              </View>
            ))
          )}
        </>
      ) : null}

      {tab === 'الحسابات' ? (
        <>
          <View
            style={[
              styles.card,
              {backgroundColor: c.surface, borderColor: c.surface2},
            ]}>
            <Text style={[styles.section, {color: c.text}]}>بحث عن حساب</Text>
            <Text style={[styles.hint, {color: c.dim}]}>
              اكتب اسم المستخدم، ثم من بطاقة الحساب اضغط «فك ربط الجهاز» إن ظهرت
              له رسالة أن الحساب مربوط بهاتف آخر. القيد يبقى على بقية الحسابات.
            </Text>
            <View style={styles.row}>
              <TextInput
                accessibilityLabel="اسم المستخدم للبحث"
                accessibilityHint="اكتب اسمًا ثم اضغط بحث"
                value={query}
                onChangeText={setQuery}
                onSubmitEditing={lookup}
                placeholder="اسم المستخدم"
                placeholderTextColor={c.dim}
                autoCapitalize="none"
                style={[
                  styles.input,
                  {backgroundColor: c.surface2, color: c.text},
                ]}
              />
              <Pressable
                accessibilityRole="button"
                onPress={lookup}
                disabled={busy}
                style={[
                  styles.smallBtn,
                  {backgroundColor: PX.accent, opacity: busy ? 0.6 : 1},
                ]}>
                {busy ? (
                  <ActivityIndicator color="#fff" />
                ) : (
                  <Text style={styles.btnText}>بحث</Text>
                )}
              </Pressable>
            </View>
            {found ? (
              <UserCard
                c={c}
                handle={found.handle}
                did={found.did}
                daysLeft={found.days_left}
                expires={found.expires_at}
                deviceBound={found.device_bound}
                deviceAt={found.device_at}
                deviceHint={found.device_hint}
                expanded
                days={days}
                setDays={setDays}
                busy={busyKey === found.did}
                notice={notice?.key === found.did ? notice : undefined}
                onGrant={n =>
                  void actCard(found.did, async () => {
                    if (n <= 0) {
                      await revokeHandle(
                        did,
                        accessJwt,
                        found.handle,
                        ownerKey || undefined,
                      )
                      return 'تم تصفير الاشتراك (0 يوم)'
                    }
                    const r = await grantHandle(
                      did,
                      accessJwt,
                      found.handle,
                      n,
                      ownerKey || undefined,
                    )
                    return `تم منح ${n} يوم — المتبقي ${r.days_left} يوم`
                  })
                }
                onRevoke={() =>
                  void actCard(found.did, async () => {
                    await revokeHandle(
                      did,
                      accessJwt,
                      found.handle,
                      ownerKey || undefined,
                    )
                    return 'تم إلغاء الاشتراك'
                  })
                }
                onBlockScreens={b =>
                  void actCard(found.did, async () => {
                    await blockScreens(
                      did,
                      accessJwt,
                      found.did,
                      b,
                      ownerKey || undefined,
                    )
                    return b ? 'تم حظر الشاشتين' : 'تم فك حظر الشاشتين'
                  })
                }
                onBan={() =>
                  void actCard(found.did, async () => {
                    await banUser(did, accessJwt, found.did, {hours: 24})
                    return 'تم الحظر 24 ساعة'
                  })
                }
                onUnban={() =>
                  void actCard(found.did, async () => {
                    await unbanUser(did, accessJwt, found.did)
                    return 'تم فك الحظر'
                  })
                }
                onResetDevice={() =>
                  void actCard(found.did, async () => {
                    await resetDevice(
                      did,
                      accessJwt,
                      found.did,
                      ownerKey || undefined,
                    )
                    return 'تم فك ربط الجهاز — يُربط عند أول فتح'
                  })
                }
              />
            ) : null}
          </View>

          <Text style={[styles.section, {color: c.text}]}>آخر 10 حسابات</Text>
          {users.map(u => (
            <UserCard
              key={u.did}
              c={c}
              handle={u.handle}
              did={u.did}
              deviceBound={u.device_bound}
              deviceAt={u.device_at}
              deviceHint={u.device_hint}
              daysLeft={
                u.expires_at > Date.now()
                  ? Math.ceil((u.expires_at - Date.now()) / 86400000)
                  : 0
              }
              expires={u.expires_at}
              expanded={selected === u.did}
              onToggle={() => setSelected(selected === u.did ? null : u.did)}
              days={days}
              setDays={setDays}
              busy={busyKey === u.did}
              notice={notice?.key === u.did ? notice : undefined}
              onGrant={n =>
                void actCard(u.did, async () => {
                  if (n <= 0) {
                    await revokeHandle(
                      did,
                      accessJwt,
                      u.handle,
                      ownerKey || undefined,
                    )
                    return 'تم تصفير الاشتراك (0 يوم)'
                  }
                  const r = await grantHandle(
                    did,
                    accessJwt,
                    u.handle,
                    n,
                    ownerKey || undefined,
                  )
                  return `تم منح ${n} يوم — المتبقي ${r.days_left} يوم`
                })
              }
              onRevoke={() =>
                void actCard(u.did, async () => {
                  await revokeHandle(
                    did,
                    accessJwt,
                    u.handle,
                    ownerKey || undefined,
                  )
                  return 'تم إلغاء الاشتراك'
                })
              }
              onBlockScreens={b =>
                void actCard(u.did, async () => {
                  await blockScreens(
                    did,
                    accessJwt,
                    u.did,
                    b,
                    ownerKey || undefined,
                  )
                  return b ? 'تم حظر الشاشتين' : 'تم فك حظر الشاشتين'
                })
              }
              onBan={() =>
                void actCard(u.did, async () => {
                  await banUser(did, accessJwt, u.did, {hours: 24})
                  return 'تم الحظر 24 ساعة'
                })
              }
              onUnban={() =>
                void actCard(u.did, async () => {
                  await unbanUser(did, accessJwt, u.did)
                  return 'تم فك الحظر'
                })
              }
              onResetDevice={() =>
                void actCard(u.did, async () => {
                  await resetDevice(
                    did,
                    accessJwt,
                    u.did,
                    ownerKey || undefined,
                  )
                  return 'تم فك ربط الجهاز — يُربط عند أول فتح'
                })
              }
            />
          ))}
        </>
      ) : null}
      {tab === 'الإصدارات' ? (
        <>
          <View
            style={[
              styles.card,
              {backgroundColor: c.surface, borderColor: c.surface2},
            ]}>
            <Text style={[styles.section, {color: c.text}]}>إيقاف إصدار</Text>
            <Text style={[styles.hint, {color: c.dim}]}>
              اكتب رقم الإصدار بالضبط (مثال 1.140.0.67) أو رقم البناء وحده (67).
              كل مستخدم على هذا الإصدار تظهر له نافذة تحديث إجبارية، وزرها يفتح
              صفحة التطبيق في Google Play.
            </Text>
            <View style={styles.row}>
              <TextInput
                accessibilityLabel="رقم الإصدار المراد إيقافه"
                accessibilityHint="اكتب رقم الإصدار ثم اضغط إيقاف"
                value={versionInput}
                onChangeText={setVersionInput}
                placeholder="1.140.0.67"
                placeholderTextColor={c.dim}
                autoCapitalize="none"
                autoCorrect={false}
                style={[
                  styles.input,
                  {backgroundColor: c.surface2, color: c.text},
                ]}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="إيقاف الإصدار"
                disabled={busy || !versionInput.trim()}
                onPress={blockVersion}
                style={({pressed}) => [
                  styles.btn,
                  styles.btnDanger,
                  {
                    opacity:
                      busy || !versionInput.trim() ? 0.5 : pressed ? 0.85 : 1,
                  },
                ]}>
                <Text style={styles.btnText}>إيقاف</Text>
              </Pressable>
            </View>
            <Text style={[styles.hint, {color: c.dim}]}>
              إصدارك الحالي: {APP_VERSION}
            </Text>
          </View>

          <View
            style={[
              styles.card,
              {backgroundColor: c.surface, borderColor: c.surface2},
            ]}>
            <Text style={[styles.section, {color: c.text}]}>
              الإصدارات الموقوفة ({settings?.blockedVersions.length ?? 0})
            </Text>
            {!settings?.blockedVersions.length ? (
              <Text style={[styles.hint, {color: c.dim}]}>
                لا توجد إصدارات موقوفة حاليًا.
              </Text>
            ) : (
              settings.blockedVersions.map(v => (
                <View
                  key={v}
                  style={[styles.versionRow, {borderColor: c.surface2}]}>
                  <Text style={[styles.versionText, {color: c.text}]}>{v}</Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`إلغاء إيقاف الإصدار ${v}`}
                    disabled={busy}
                    onPress={() => unblockVersion(v)}
                    style={({pressed}) => [
                      styles.chipBtn,
                      {
                        borderColor: PX.ok,
                        opacity: busy ? 0.5 : pressed ? 0.8 : 1,
                      },
                    ]}>
                    <Text style={[styles.chipText, {color: PX.ok}]}>
                      إلغاء الإيقاف
                    </Text>
                  </Pressable>
                </View>
              ))
            )}
          </View>
        </>
      ) : null}

      {tab === 'الأحداث' ? (
        <>
          <Text style={[styles.section, {color: c.text}]}>آخر 10 أحداث</Text>
          {events.length ? (
            events.map(e => <EventRow key={e.id} c={c} e={e} />)
          ) : (
            <Text style={[styles.hint, {color: c.dim}]}>
              لا توجد أحداث بعد.
            </Text>
          )}
        </>
      ) : null}

      {tab === 'الهجمات' ? (
        <>
          <Text style={[styles.section, {color: c.text}]}>
            الحسابات المحظورة
          </Text>
          {bans.length ? (
            bans.map((b, i) => (
              <View
                key={`${b.kind}-${b.target}-${i}`}
                style={[
                  styles.rowCard,
                  {backgroundColor: c.surface, borderColor: PX.danger + '55'},
                ]}>
                <View style={{flex: 1}}>
                  <Text
                    style={[styles.rowTitle, {color: c.text}]}
                    numberOfLines={1}>
                    {b.target}
                  </Text>
                  <Text style={[styles.hint, {color: c.dim}]}>
                    {b.reason} ·{' '}
                    {b.until ? `حتى ${formatDate(b.until)}` : 'دائم'}
                  </Text>
                </View>
                <Text style={{color: PX.danger, fontWeight: '800'}}>
                  {b.kind}
                </Text>
              </View>
            ))
          ) : (
            <Text style={[styles.hint, {color: c.dim}]}>لا توجد حظرات.</Text>
          )}

          <Text style={[styles.section, {color: c.text}]}>أحداث مشبوهة</Text>
          {attackEvents.length ? (
            attackEvents.map(e => <EventRow key={e.id} c={c} e={e} danger />)
          ) : (
            <Text style={[styles.hint, {color: c.dim}]}>
              لا توجد أحداث مشبوهة.
            </Text>
          )}
        </>
      ) : null}
    </ScrollView>
  )
}

function SwitchRow({
  c,
  label,
  on,
  onPress,
}: {
  c: ReturnType<typeof palette>
  label: string
  on: boolean
  onPress: () => void
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={styles.switchRow}>
      <Text style={{color: c.text, fontSize: 14, fontWeight: '600'}}>
        {label}
      </Text>
      <View
        style={[
          styles.switch,
          {
            backgroundColor: on ? PX.ok : c.surface2,
            borderColor: on ? PX.ok : c.surface2,
          },
        ]}>
        <View
          style={[
            styles.knob,
            {
              backgroundColor: '#fff',
              alignSelf: on ? 'flex-end' : 'flex-start',
            },
          ]}
        />
      </View>
    </Pressable>
  )
}

function UserCard({
  c,
  handle,
  did,
  daysLeft,
  expires,
  expanded,
  onToggle,
  days,
  setDays,
  busy,
  notice,
  onGrant,
  onRevoke,
  onBlockScreens,
  onBan,
  onUnban,
  onResetDevice,
  deviceBound,
  deviceAt,
  deviceHint,
}: {
  c: ReturnType<typeof palette>
  handle: string
  did: string
  daysLeft: number
  expires: number
  deviceBound?: boolean
  deviceAt?: number
  deviceHint?: string
  expanded: boolean
  onToggle?: () => void
  days: string
  setDays: (v: string) => void
  busy: boolean
  notice?: {ok: boolean; text: string}
  onGrant: (n: number) => void
  onRevoke: () => void
  onBlockScreens: (b: boolean) => void
  onBan: () => void
  onUnban: () => void
  onResetDevice: () => void
}) {
  const active = daysLeft > 0
  return (
    <View
      style={[
        styles.card,
        {backgroundColor: c.surface, borderColor: c.surface2},
      ]}>
      <Pressable
        accessibilityRole="button"
        onPress={onToggle}
        style={styles.row}>
        <View
          style={[styles.dot, {backgroundColor: active ? PX.ok : PX.danger}]}
        />
        <View style={{flex: 1}}>
          <Text style={[styles.rowTitle, {color: c.text}]} numberOfLines={1}>
            @{handle || did.slice(0, 14)}
          </Text>
          <Text style={[styles.hint, {color: c.dim}]}>
            {active
              ? `متبقي ${daysLeft} يوم · ينتهي ${formatDate(expires)}`
              : 'غير مشترك'}
          </Text>
        </View>
        {busy ? (
          <ActivityIndicator color={PX.accent} style={{marginEnd: 8}} />
        ) : null}
        <Text style={{color: c.dim, fontSize: 18}}>{expanded ? '⌃' : '⌄'}</Text>
      </Pressable>

      {expanded ? (
        <View style={{gap: 10, marginTop: 10}}>
          <Text style={[styles.hint, {color: deviceBound ? PX.gold : c.dim}]}>
            {deviceLabel(deviceBound, deviceAt, deviceHint)}
          </Text>
          <View style={styles.chips}>
            {[7, 30, 90, 365].map(n => (
              <Pressable
                accessibilityRole="button"
                key={n}
                disabled={busy}
                onPress={() => onGrant(n)}
                style={[
                  styles.chip,
                  {
                    backgroundColor: PX.accent + '22',
                    borderColor: PX.accent + '55',
                  },
                ]}>
                <Text style={[styles.chipText, {color: PX.accent}]}>
                  +{n === 365 ? 'سنة' : n === 30 ? 'شهر' : `${n} يوم`}
                </Text>
              </Pressable>
            ))}
          </View>

          <Text style={[styles.hint, {color: c.dim}]}>
            اكتب عدد الأيام ثم «تعيين»، أو صفر لإلغاء الاشتراك.
          </Text>
          <View style={styles.row}>
            <TextInput
              accessibilityLabel="عدد أيام الاشتراك"
              accessibilityHint="صفر يلغي الاشتراك"
              value={days}
              onChangeText={setDays}
              keyboardType="number-pad"
              placeholder="أيام مخصصة"
              placeholderTextColor={c.dim}
              style={[
                styles.daysInput,
                {backgroundColor: c.surface2, color: c.text},
              ]}
            />
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() =>
                onGrant(Math.max(0, Math.floor(Number(days) || 0)))
              }
              style={[styles.smallBtn, {backgroundColor: PX.accent}]}>
              <Text style={styles.btnText}>تعيين</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={onRevoke}
              style={[
                styles.smallBtn,
                {borderWidth: 1.4, borderColor: PX.danger},
              ]}>
              <Text style={[styles.btnText, {color: PX.danger}]}>إلغاء</Text>
            </Pressable>
          </View>

          <View style={styles.chips}>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => onBlockScreens(true)}
              style={[
                styles.chip,
                {backgroundColor: PX.gold + '22', borderColor: PX.gold + '55'},
              ]}>
              <Text style={[styles.chipText, {color: PX.gold}]}>
                حظر الشاشتين
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={() => onBlockScreens(false)}
              style={[
                styles.chip,
                {backgroundColor: PX.ok + '22', borderColor: PX.ok + '55'},
              ]}>
              <Text style={[styles.chipText, {color: PX.ok}]}>
                فك حظر الشاشتين
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={onBan}
              style={[
                styles.chip,
                {
                  backgroundColor: PX.danger + '22',
                  borderColor: PX.danger + '55',
                },
              ]}>
              <Text style={[styles.chipText, {color: PX.danger}]}>
                حظر 24 س
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={busy}
              onPress={onUnban}
              style={[
                styles.chip,
                {backgroundColor: c.surface2, borderColor: c.surface2},
              ]}>
              <Text style={[styles.chipText, {color: c.dim}]}>فك الحظر</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityHint="يسمح للحساب بالربط على هاتف جديد"
              disabled={busy}
              onPress={() =>
                Alert.alert(
                  'فك ربط الجهاز',
                  `سيُسمح لـ @${handle} بالربط على أول هاتف يفتح الحساب، ويبقى القيد مفعّلًا على كل الحسابات الأخرى.`,
                  [
                    {text: 'إلغاء', style: 'cancel'},
                    {
                      text: 'فك الربط',
                      style: 'destructive',
                      onPress: onResetDevice,
                    },
                  ],
                )
              }
              style={[
                styles.chip,
                {backgroundColor: PX.gold + '22', borderColor: PX.gold + '55'},
              ]}>
              <Text style={[styles.chipText, {color: PX.gold}]}>
                فك ربط الجهاز
              </Text>
            </Pressable>
          </View>

          {busy ? (
            <Text style={[styles.hint, {color: PX.accent}]}>جارٍ التنفيذ…</Text>
          ) : null}
          {!busy && notice ? (
            <View
              style={[
                styles.notice,
                {
                  backgroundColor: (notice.ok ? PX.ok : PX.danger) + '1A',
                  borderColor: (notice.ok ? PX.ok : PX.danger) + '55',
                },
              ]}>
              <Text
                style={[
                  styles.noticeText,
                  {color: notice.ok ? PX.ok : PX.danger},
                ]}>
                {notice.ok ? '✓ ' : '✕ '}
                {notice.text}
              </Text>
            </View>
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

function EventRow({
  c,
  e,
  danger,
}: {
  c: ReturnType<typeof palette>
  e: OwnerEvent
  danger?: boolean
}) {
  return (
    <View
      style={[
        styles.rowCard,
        {
          backgroundColor: c.surface,
          borderColor: danger ? PX.danger + '55' : c.surface2,
        },
      ]}>
      <View
        style={[styles.dot, {backgroundColor: danger ? PX.danger : PX.accent}]}
      />
      <View style={{flex: 1}}>
        <Text style={[styles.rowTitle, {color: c.text}]} numberOfLines={1}>
          {KIND_LABEL[e.kind] || e.kind} · @{e.handle || e.did.slice(0, 12)}
        </Text>
        <Text style={[styles.hint, {color: c.dim}]}>{ago(e.created_at)}</Text>
      </View>
    </View>
  )
}

function Stat({
  c,
  icon,
  color,
  label,
  value,
  width,
}: {
  c: ReturnType<typeof palette>
  icon: string
  color: string
  label: string
  value?: number
  width: number
}) {
  return (
    <View
      style={[
        styles.stat,
        {backgroundColor: c.surface, borderColor: c.surface2, width},
      ]}>
      <View style={{flexDirection: 'row', alignItems: 'center', gap: 6}}>
        <View
          style={{width: 8, height: 8, borderRadius: 4, backgroundColor: color}}
        />
        <Text style={{fontSize: 16}}>{icon}</Text>
      </View>
      <Text style={[styles.statValue, {color: c.text}]}>{value ?? 0}</Text>
      <Text style={[styles.statLabel, {color: c.dim}]}>{label}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  content: {padding: 16, gap: 12, paddingBottom: 60},
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: PX.r.lg,
    borderWidth: 1,
    padding: 16,
  },
  heroTitle: {fontSize: 19, fontWeight: '900', letterSpacing: 0.2},
  heroBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabs: {flexDirection: 'row', gap: 8, paddingBottom: 4, paddingRight: 8},
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 30,
    borderWidth: 1,
    paddingVertical: 9,
    paddingHorizontal: 14,
  },
  tabActive: {
    shadowColor: PX.accent,
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: {width: 0, height: 3},
    elevation: 3,
  },
  tabText: {fontSize: 12.5, fontWeight: '800'},
  card: {
    borderRadius: PX.r.lg,
    borderWidth: 1,
    padding: 16,
    gap: 10,
    shadowColor: '#000',
    shadowOpacity: 0.1,
    shadowRadius: 10,
    shadowOffset: {width: 0, height: 4},
    elevation: 2,
  },
  btnDanger: {paddingHorizontal: 18, backgroundColor: PX.danger},
  versionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  versionText: {fontSize: 14, fontWeight: '800'},
  chipBtn: {
    borderWidth: 1.2,
    borderRadius: 30,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  title: {fontSize: 16, fontWeight: '800'},
  hint: {fontSize: 12, lineHeight: 18},
  section: {fontSize: 14, fontWeight: '800', marginTop: 8},
  grid: {flexDirection: 'row', flexWrap: 'wrap', gap: 10},
  stat: {
    borderRadius: PX.r.md,
    borderWidth: 1,
    padding: 12,
    gap: 3,
  },
  statValue: {fontSize: 18, fontWeight: '900'},
  statLabel: {fontSize: 10.5},
  row: {flexDirection: 'row', gap: 10, alignItems: 'center'},
  input: {
    flex: 1,
    borderRadius: PX.r.md,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
  },
  daysInput: {
    flex: 1,
    borderRadius: PX.r.md,
    paddingHorizontal: 12,
    paddingVertical: 11,
    fontSize: 14,
  },
  btn: {borderRadius: PX.r.md, paddingVertical: 12, alignItems: 'center'},
  smallBtn: {
    borderRadius: PX.r.md,
    paddingHorizontal: 16,
    paddingVertical: 11,
    alignItems: 'center',
  },
  btnText: {color: '#fff', fontWeight: '800', fontSize: 13},
  msg: {fontSize: 13, textAlign: 'center'},
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 6,
  },
  switch: {
    width: 44,
    height: 24,
    borderRadius: 12,
    borderWidth: 1,
    padding: 2,
    justifyContent: 'center',
  },
  knob: {width: 18, height: 18, borderRadius: 9},
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: PX.r.md,
    borderWidth: 1,
    padding: 12,
  },
  rowTitle: {fontSize: 13.5, fontWeight: '700'},
  dot: {width: 9, height: 9, borderRadius: 5},
  chips: {flexDirection: 'row', flexWrap: 'wrap', gap: 8},
  chip: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  notice: {
    borderRadius: 10,
    borderWidth: 1.2,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  noticeText: {fontSize: 13, fontWeight: '800'},
  chipText: {fontSize: 12, fontWeight: '800'},
  adPicker: {
    height: 120,
    borderRadius: PX.r.md,
    borderWidth: 1,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  adPreview: {width: '100%', height: '100%'},
  adThumb: {width: 54, height: 54, borderRadius: PX.r.sm},
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  stepBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: {fontSize: 20, fontWeight: '900', lineHeight: 22},
  stepValue: {
    minWidth: 74,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: PX.r.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepValueNum: {fontSize: 20, fontWeight: '900'},
  stepValueUnit: {fontSize: 10.5, fontWeight: '700'},
  stepChip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 30,
    borderWidth: 1,
  },
  stepChipText: {fontSize: 12, fontWeight: '800'},
})

/** رابط مطلق لصور الإعلانات: الخادم يخزّنها كمسار نسبي. */
function absoluteUrl(url: string): string {
  if (!url) return ''
  if (/^https?:\/\//i.test(url)) return url
  return `${BASE}${url}`
}

/**
 * عدّاد أيام بحدود واضحة: زرّا زيادة/نقصان، وأزرار سريعة، ويقبل الصفر
 * (صفر يوم = إيقاف الفترة المجانية تمامًا).
 */
function DayStepper({
  c,
  value,
  onChange,
  disabled,
}: {
  c: ReturnType<typeof palette>
  value: number
  onChange: (n: number) => void
  disabled?: boolean
}) {
  const clamp = (n: number) => Math.max(0, Math.min(365, Math.floor(n)))
  return (
    <View style={styles.stepperRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="إنقاص يوم"
        accessibilityHint="ينقص مدة التجربة المجانية يوماً واحداً"
        disabled={disabled || value <= 0}
        onPress={() => onChange(clamp(value - 1))}
        style={[
          styles.stepBtn,
          {
            backgroundColor: c.surface2,
            borderColor: c.dim + '33',
            opacity: disabled || value <= 0 ? 0.4 : 1,
          },
        ]}>
        <Text style={[styles.stepBtnText, {color: c.text}]}>−</Text>
      </Pressable>

      <View
        style={[
          styles.stepValue,
          {backgroundColor: PX.accent + '1A', borderColor: PX.accent},
        ]}>
        <Text style={[styles.stepValueNum, {color: PX.accent}]}>{value}</Text>
        <Text style={[styles.stepValueUnit, {color: c.dim}]}>يوم</Text>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="زيادة يوم"
        accessibilityHint="يزيد مدة التجربة المجانية يوماً واحداً"
        disabled={disabled || value >= 365}
        onPress={() => onChange(clamp(value + 1))}
        style={[
          styles.stepBtn,
          {
            backgroundColor: c.surface2,
            borderColor: c.dim + '33',
            opacity: disabled || value >= 365 ? 0.4 : 1,
          },
        ]}>
        <Text style={[styles.stepBtnText, {color: c.text}]}>+</Text>
      </Pressable>

      {[0, 3, 7, 14, 30].map(n => {
        const active = value === n
        return (
          <Pressable
            key={n}
            accessibilityRole="button"
            accessibilityLabel={n === 0 ? 'صفر يوم' : `${n} يوم`}
            accessibilityHint="يضبط مدة التجربة المجانية فوراً"
            disabled={disabled}
            onPress={() => onChange(n)}
            style={[
              styles.stepChip,
              {
                backgroundColor: active ? PX.accent : c.surface2,
                borderColor: active ? PX.accent : c.dim + '33',
              },
            ]}>
            <Text
              style={[styles.stepChipText, {color: active ? '#fff' : c.dim}]}>
              {n}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}
