import {useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import {useSafeAreaInsets} from 'react-native-safe-area-context'

import {useTheme} from '#/alf'
import {AnnouncementsBanner} from '#/features/phonex/AnnouncementsBanner'
import {PX_MAX_CONTENT, usePxLayout} from '#/features/phonex/layout'
import {
  ApiError,
  type Brand,
  type CompatResult,
  hydrateBrands,
  listBrands,
  ownerCompatAdd,
  ownerCompatDelete,
  ownerCompatList,
  ownerCompatPatch,
  type OwnerCompatRecord,
  peekBrands,
  prefetchCompat,
  searchCompat,
} from '#/features/phonex/api'
import {BrandLogo} from '#/features/phonex/BrandLogo'
import {
  clearCompatCache,
  loadCompatCache,
  peekCompatCache,
  saveCompatCache,
} from '#/features/phonex/compat-cache'
import {
  mergeModels,
  modelLines,
  removeModel,
  splitModelLines,
} from '#/features/phonex/compat-edit'
import {
  MIN_QUERY,
  matchingModels,
  searchCompatPool,
} from '#/features/phonex/compat-search'
import {highlightParts} from '#/features/phonex/search'
import {SupportFab} from '#/features/phonex/SupportFab'
import {TablerIcon, type TablerName} from '#/features/phonex/TablerIcons'
import {PxPressable} from '#/features/phonex/PxPressable'
import {accentColor, palette, PX} from '#/features/phonex/theme'
import {
  CompatConfirmModal,
  CompatRowModal,
  CompatTextModal,
} from './CompatEditor'

/** أقصى عدد بطاقات تُعرض للمستخدم في البحث الواسع. */
const MAX_ROWS = 80

const TYPES = [
  {key: 'SCREEN', label: 'شاشات', icon: 'device-mobile', color: '#4D8DFF'},
  {key: 'BATTERY', label: 'بطاريات', icon: 'battery', color: '#2EE6A8'},
  {key: 'GLASS', label: 'زجاج', icon: 'shield-check', color: '#8B5CF6'},
] as const

function typeMeta(type: string) {
  const key = String(type || '').toUpperCase()
  return (
    TYPES.find(t => t.key === key) || {
      key,
      label: type || 'أخرى',
      icon: 'tool' as const,
      color: PX.cyan,
    }
  )
}

/**
 * شاشة التوافقات — مطابقة لتصميم فون إكس:
 * شبكة شركات بأيقوناتها، وبالنقر على شركة يظهر اختيار النوع ثم البحث.
 */
export function CompatScreen({
  did,
  accessJwt,
  isOwner = false,
  onDetailChange,
}: {
  did: string
  accessJwt: string
  isOwner?: boolean
  /** يبلّغ الحاوية عند الدخول لشركة كي تُخفي الشريط العلوي. */
  onDetailChange?: (inDetail: boolean) => void
}) {
  const scheme = useTheme().name
  const c = palette(scheme)
  const insets = useSafeAreaInsets()
  const {desktop, brandCols, resultCols, cardW} = usePxLayout()

  const [brands, setBrands] = useState<Brand[]>(() => peekBrands())
  const [filter, setFilter] = useState('')
  const [loading, setLoading] = useState(() => peekBrands().length === 0)
  const [error, setError] = useState<string | null>(null)

  const [selected, setSelected] = useState<Brand | null>(null)
  const [type, setType] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [focused, setFocused] = useState(false)
  /*
   * كل صفوف الشركة/النوع تُنزَّل إلى الجهاز مرة واحدة وتُخزَّن محليًا، فالبحث
   * يقع على الذاكرة فورًا مع كل حرف بلا انتظار الشبكة.
   */
  const [pool, setPool] = useState<CompatResult[]>([])
  const [poolTotal, setPoolTotal] = useState(0)
  const [poolLoading, setPoolLoading] = useState(false)
  /** احتياطي فقط إذا فشل التنزيل المسبق: بحث مباشر على الخادم. */
  const [remote, setRemote] = useState<CompatResult[]>([])
  const [remoteSearching, setRemoteSearching] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const poolToken = useRef(0)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setBrands(await listBrands(did, accessJwt))
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'تعذّر تحميل الشركات')
    } finally {
      setLoading(false)
    }
  }, [did, accessJwt])

  useEffect(() => {
    void hydrateBrands().then(list => {
      if (list.length) setBrands(list)
    })
    void load()
  }, [load])

  const visible = useMemo(() => {
    const f = filter.trim().toLowerCase()
    if (!f) return brands
    return brands.filter(b =>
      `${b.name || ''} ${b.label || ''} ${(b.members || []).join(' ')}`
        .toLowerCase()
        .includes(f),
    )
  }, [brands, filter])

  /*
   * التنزيل المسبق: تُقرأ نسخة الجهاز فورًا (إن وُجدت) ثم يُحدَّث الصفّ كله من
   * الخادم في الخلفية. البحث بعد ذلك محلي بالكامل.
   */
  const loadPool = useCallback(
    async (brandFile: string, t: string) => {
      const token = ++poolToken.current
      const hot = peekCompatCache(did, brandFile, t)
      if (hot) {
        setPool(hot)
        setPoolTotal(hot.length)
      }
      setPoolLoading(!hot)
      setNote(null)
      try {
        const stored = hot ?? (await loadCompatCache(did, brandFile, t))
        if (token !== poolToken.current) return
        if (stored) {
          setPool(stored)
          setPoolTotal(stored.length)
          setPoolLoading(false)
        }
        const r = await prefetchCompat(did, accessJwt, brandFile, t)
        if (token !== poolToken.current) return
        if (r.bulk) {
          setPool(r.results)
          setPoolTotal(r.total)
          void saveCompatCache(did, brandFile, t, r.results)
        }
      } catch (e: unknown) {
        if (token !== poolToken.current) return
        // رفض الخادم يعني اشتراكًا منتهيًا أو توافقات مقفلة: لا نُبقي نسخة محلية.
        if (e instanceof ApiError && e.status === 403) {
          setPool([])
          setPoolTotal(0)
          void clearCompatCache()
        }
        setNote(e instanceof Error ? e.message : 'تعذّر تحميل التوافقات')
      } finally {
        if (token === poolToken.current) setPoolLoading(false)
      }
    },
    [did, accessJwt],
  )

  const openBrand = (b: Brand) => {
    setSelected(b)
    setType('SCREEN')
    setQuery('')
    setPool([])
    setPoolTotal(0)
    setRemote([])
    setOwnerRecords([])
    setNote(null)
    void loadPool(b.file.replace(/\.json$/i, ''), 'SCREEN')
  }

  useEffect(() => {
    onDetailChange?.(!!selected)
  }, [selected, onDetailChange])

  useEffect(() => {
    return () => onDetailChange?.(false)
  }, [onDetailChange])

  const selectType = (t: string) => {
    if (type === t) return
    setType(t)
    setQuery('')
    setPool([])
    setPoolTotal(0)
    setRemote([])
    void loadPool(selected?.file?.replace(/\.json$/i, '') ?? '', t)
  }

  const onChangeQuery = (v: string) => {
    setQuery(v)
  }

  /*
   * احتياطي: إذا فشل التنزيل المسبق (شبكة أو حصة) ولم يبق صفّ محلي، نبحث على
   * الخادم مباشرة كي لا تبقى الشاشة فارغة.
   */
  useEffect(() => {
    const q = query.trim()
    const file = selected?.file?.replace(/\.json$/i, '') ?? ''
    const complete = pool.length > 0 && pool.length >= poolTotal
    if (!type || !file || !q || complete) {
      setRemote([])
      setRemoteSearching(false)
      return
    }
    let alive = true
    const timer = setTimeout(() => {
      if (!alive) return
      setRemoteSearching(true)
      searchCompat(did, accessJwt, q, file, type)
        .then(r => {
          if (!alive) return
          setRemote(r.results)
          setNote(null)
        })
        .catch((e: unknown) => {
          if (!alive) return
          setRemote([])
          setNote(e instanceof Error ? e.message : 'تعذّر البحث')
        })
        .finally(() => {
          if (alive) setRemoteSearching(false)
        })
    }, 300)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [query, type, selected, did, accessJwt, pool.length, poolTotal])

  /*
   * لا نتائج قبل الكتابة إطلاقًا: الصفّ المحمَّل كله ليس عرضًا، بل مادة بحث.
   * حرف واحد يكفي لأن التطابق محلي وفوري.
   */
  const merged = useMemo(() => {
    if (!remote.length) return pool
    const byId = new Map(pool.map(r => [r.id, r]))
    for (const r of remote) if (!byId.has(r.id)) byId.set(r.id, r)
    return [...byId.values()]
  }, [pool, remote])

  const results = useMemo(
    () => (type ? searchCompatPool(merged, query, {dedupe: !isOwner}) : []),
    [merged, query, type, isOwner],
  )

  /*
   * وضع المالك: نفس الشاشة ونفس البحث، لكن السجلات تأتي من مسار المالك
   * فتشمل ما أضافه أو عدّله، وتظهر فوقها أدوات الإضافة والتعديل.
   */
  const brandFile = selected?.file?.replace(/\.json$/i, '') ?? ''
  const [ownerRecords, setOwnerRecords] = useState<OwnerCompatRecord[]>([])
  const [ownerTypes, setOwnerTypes] = useState<string[]>([])
  const [ownerTick, setOwnerTick] = useState(0)
  const [saving, setSaving] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [rowDraft, setRowDraft] = useState<{
    mode: 'add' | 'edit'
    id?: string
    models: string[]
    sub: string
    type: string
  } | null>(null)
  const [textDraft, setTextDraft] = useState<CompatResult | null>(null)
  const [confirmDraft, setConfirmDraft] = useState<{
    title: string
    body: string
    label: string
    run: () => Promise<void>
  } | null>(null)

  /*
   * زر الرجوع في أندرويد كان يُغلق التطبيق: الشركة حالة داخلية لا مسار في
   * الملاح، فنتقاطع معه ونصعد مستوى واحدًا في كل ضغطة.
   */
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (confirmDraft) {
        setConfirmDraft(null)
        return true
      }
      if (textDraft) {
        setTextDraft(null)
        return true
      }
      if (rowDraft) {
        setRowDraft(null)
        return true
      }
      if (selected) {
        setSelected(null)
        return true
      }
      return false
    })
    return () => sub.remove()
  }, [confirmDraft, textDraft, rowDraft, selected])

  const say = useCallback((m: string) => {
    if (toastTimer.current) clearTimeout(toastTimer.current)
    setToast(m)
    toastTimer.current = setTimeout(() => setToast(null), 2200)
  }, [])

  useEffect(
    () => () => {
      if (toastTimer.current) clearTimeout(toastTimer.current)
    },
    [],
  )

  const reloadOwner = useCallback(async () => {
    if (!isOwner || !brandFile || !type) return
    try {
      const r = await ownerCompatList(did, accessJwt, brandFile, {type})
      setOwnerRecords(r.records)
      if (r.types.length) setOwnerTypes(r.types)
      setNote(null)
    } catch (e: unknown) {
      setNote(e instanceof Error ? e.message : 'تعذّر تحميل سجلات المالك')
    }
  }, [isOwner, brandFile, type, did, accessJwt])

  useEffect(() => {
    void reloadOwner()
  }, [reloadOwner, ownerTick])

  const matches = useMemo(() => {
    // وضع المالك أيضًا لا يعرض شيئًا قبل البحث: الصفوف مادة بحث لا قائمة.
    if (!isOwner) return results
    return searchCompatPool(ownerRecords, query, {dedupe: false})
  }, [isOwner, results, ownerRecords, query])

  /*
   * للمستخدم العادي تُعرض أول MAX_ROWS فقط: البحث الواسع («smart») قد يعطي
   * مئات الصفوف، والقائمة التي لا تنتهي أسوأ من رسالة تدعو لتضييق البحث.
   * المالك يرى الكل كي يصل إلى أي صفّ يريد تعديله.
   */
  const shown = useMemo(
    () => (isOwner ? matches : matches.slice(0, MAX_ROWS)),
    [isOwner, matches],
  )

  /* أمثلة حقيقية من صفوف الشركة تظهر عند الفراغ، فلا يخمّن المستخدم صيغة الاسم. */
  const suggestions = useMemo(() => {
    const out: string[] = []
    for (const r of pool) {
      const m = r.models[0]
      if (m && !out.includes(m)) out.push(m)
      if (out.length >= 4) break
    }
    return out
  }, [pool])

  const applyPatched = useCallback(
    (rec: OwnerCompatRecord) => {
      setOwnerRecords(prev => {
        const sameType = String(rec.type || '').toUpperCase() === type
        if (!sameType) return prev.filter(r => r.id !== rec.id)
        return prev.some(r => r.id === rec.id)
          ? prev.map(r => (r.id === rec.id ? {...r, ...rec} : r))
          : [rec, ...prev]
      })
    },
    [type],
  )

  const afterWrite = useCallback(() => {
    // التعديل يغيّر الصفّ المحلي، فنُسقط النسخة المخزَّنة ونعيد التحميل.
    setRemote([])
    void clearCompatCache()
    if (brandFile && type) void loadPool(brandFile, type)
  }, [brandFile, type, loadPool])

  const saveRowDraft = async (v: {
    models: string[]
    sub: string
    type: string
  }) => {
    if (!rowDraft) return
    setSaving(true)
    setNote(null)
    try {
      if (rowDraft.mode === 'add') {
        await ownerCompatAdd(did, accessJwt, brandFile, [
          {
            compatibleModels: v.models,
            componentType: v.type,
            subCategory: v.sub,
          },
        ])
        afterWrite()
        setOwnerTick(t => t + 1)
        say('تم')
      } else if (rowDraft.id) {
        const rec = await ownerCompatPatch(
          did,
          accessJwt,
          brandFile,
          rowDraft.id,
          {
            compatibleModels: v.models,
            componentType: v.type,
            subCategory: {name: v.sub},
          },
        )
        applyPatched(rec)
        afterWrite()
        say('تم حفظ التعديل')
      }
      setRowDraft(null)
    } catch (e: unknown) {
      setNote(e instanceof Error ? e.message : 'تعذر الحفظ')
    } finally {
      setSaving(false)
    }
  }

  const addTextTo = async (text: string) => {
    const row = textDraft
    if (!row) return
    setSaving(true)
    setNote(null)
    try {
      const list = mergeModels(row.models, splitModelLines(text))
      const rec = await ownerCompatPatch(did, accessJwt, brandFile, row.id, {
        compatibleModels: list,
      })
      applyPatched(rec)
      afterWrite()
      say('تمت إضافة النصّ')
      setTextDraft(null)
    } catch (e: unknown) {
      setNote(e instanceof Error ? e.message : 'تعذر الحفظ')
    } finally {
      setSaving(false)
    }
  }

  const askRemoveModel = (row: CompatResult, model: string) => {
    const left = removeModel(row.models, model)
    const last = left.length === 0
    setConfirmDraft({
      title: `حذف «${model}» من الصفّ؟`,
      body: last
        ? 'هذا آخر نصّ في الصفّ، فيُحذف الصفّ كاملاً لأنه لن يبقى فيه ما يُبحث.'
        : 'يُحذف هذا النصّ وحده ويبقى بقية الصفّ كما هو.',
      label: last ? 'حذف الصفّ' : 'حذف',
      run: async () => {
        if (last) {
          await ownerCompatDelete(did, accessJwt, brandFile, row.id)
          setOwnerRecords(prev => prev.filter(r => r.id !== row.id))
          afterWrite()
          say('تم حذف الصفّ')
        } else {
          const rec = await ownerCompatPatch(
            did,
            accessJwt,
            brandFile,
            row.id,
            {
              compatibleModels: left,
            },
          )
          applyPatched(rec)
          afterWrite()
          say('تم حذف النصّ')
        }
      },
    })
  }

  const askDeleteRow = (row: CompatResult) => {
    setConfirmDraft({
      title: 'حذف الصفّ؟',
      body: 'يُخفى من نتائج البحث. البيانات الأصلية لا تُمسّ ويمكن التراجع عنه.',
      label: 'حذف',
      run: async () => {
        await ownerCompatDelete(did, accessJwt, brandFile, row.id)
        setOwnerRecords(prev => prev.filter(r => r.id !== row.id))
        afterWrite()
        say('تم حذف الصفّ')
      },
    })
  }

  const runConfirm = async () => {
    if (!confirmDraft) return
    setSaving(true)
    setNote(null)
    try {
      await confirmDraft.run()
      setConfirmDraft(null)
    } catch (e: unknown) {
      setNote(e instanceof Error ? e.message : 'تعذر الحفظ')
    } finally {
      setSaving(false)
    }
  }

  if (selected) {
    const meta = type ? typeMeta(type) : null
    const accent = accentColor()
    return (
      <View style={[styles.root, {backgroundColor: c.bg}]}>
        <SupportFab bottom={24} />
        <View
          style={[
            styles.detailTop,
            {paddingTop: insets.top + 8},
            desktop && styles.gridWide,
          ]}>
          <View style={styles.titleRow}>
            <PxPressable
              accessibilityRole="button"
              accessibilityLabel="رجوع إلى قائمة الشركات"
              onPress={() => setSelected(null)}
              style={[
                styles.backBtn,
                {backgroundColor: c.surface, borderColor: c.surface2},
              ]}
              hoverStyle={{borderColor: accent + '66'}}>
              <TablerIcon
                name="chevron-right"
                size={16}
                color={c.text}
                strokeWidth={2.6}
              />
            </PxPressable>
            <View
              style={[
                styles.brandTile,
                {
                  backgroundColor:
                    scheme === 'light' ? '#fff' : 'rgba(255,255,255,0.06)',
                  borderColor: c.dim + '22',
                },
              ]}>
              <BrandLogo name={selected.key || selected.label} size={26} />
            </View>
            <View style={styles.titleTexts}>
              <Text
                numberOfLines={1}
                style={[styles.brandTitle, {color: c.text}]}>
                {selected.name || selected.label}
              </Text>
              <Text numberOfLines={1} style={[styles.brandSub, {color: c.dim}]}>
                {meta ? `توافقات ${meta.label}` : 'اختر نوع القطعة للبحث'}
              </Text>
            </View>
          </View>

          <View
            style={[
              styles.segmented,
              {backgroundColor: c.surface, borderColor: c.surface2},
            ]}>
            {TYPES.map(t => {
              const active = type === t.key
              return (
                <PxPressable
                  accessibilityRole="button"
                  accessibilityState={{selected: active}}
                  key={t.key}
                  onPress={() => selectType(t.key)}
                  style={[
                    styles.segment,
                    active && {
                      backgroundColor: t.color + '1C',
                      borderColor: t.color + '5C',
                    },
                  ]}>
                  <TablerIcon
                    name={t.icon}
                    size={15}
                    color={active ? t.color : c.dim}
                    strokeWidth={2}
                  />
                  <Text
                    numberOfLines={1}
                    maxFontSizeMultiplier={1}
                    style={[
                      styles.segmentText,
                      {color: active ? t.color : c.dim},
                    ]}>
                    {t.label}
                  </Text>
                </PxPressable>
              )
            })}
          </View>

          <View
            style={[
              styles.searchBox,
              {
                backgroundColor: focused ? accent + '0F' : c.surface,
                borderColor: focused ? accent : c.surface2,
                shadowColor: accent,
                shadowOpacity: focused ? 0.35 : 0,
              },
            ]}>
            <View
              style={[
                styles.searchBadge,
                {backgroundColor: accent + (focused ? '26' : '12')},
              ]}>
              <TablerIcon
                name="search"
                size={16}
                color={focused ? accent : c.dim}
                strokeWidth={2.2}
              />
            </View>
            <TextInput
              accessibilityLabel="بحث في التوافقات"
              accessibilityHint="اكتب موديل الجهاز، حرفان على الأقل"
              value={query}
              onChangeText={onChangeQuery}
              onFocus={() => setFocused(true)}
              onBlur={() => setFocused(false)}
              placeholder={
                meta
                  ? `ابحث في ${meta.label}… مثال: smart 5`
                  : 'اختر النوع أولًا ثم ابحث'
              }
              placeholderTextColor={c.dim}
              editable={!!type}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              style={[styles.searchInput, {color: c.text}]}
            />
            {query ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="مسح البحث"
                hitSlop={8}
                onPress={() => onChangeQuery('')}
                style={[styles.clearBtn, {backgroundColor: c.surface2}]}>
                <TablerIcon name="x" size={11} color={c.text} strokeWidth={3} />
              </Pressable>
            ) : null}
          </View>

          {type && !query.trim() && suggestions.length ? (
            <View style={styles.suggestRow}>
              <Text style={[styles.suggestLabel, {color: c.dim}]}>جرّب</Text>
              {suggestions.map(s => (
                <Pressable
                  accessibilityRole="button"
                  key={s}
                  onPress={() => onChangeQuery(s)}
                  style={[
                    styles.suggestChip,
                    {backgroundColor: c.surface, borderColor: c.surface2},
                  ]}>
                  <Text
                    numberOfLines={1}
                    style={[styles.suggestText, {color: c.text}]}>
                    {s}
                  </Text>
                </Pressable>
              ))}
            </View>
          ) : null}

          {isOwner && type ? (
            <View style={styles.ownerBar}>
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  setRowDraft({mode: 'add', models: [], sub: '', type})
                }
                style={[
                  styles.ownerAdd,
                  {
                    backgroundColor: accent + '18',
                    borderColor: accent + '55',
                  },
                ]}>
                <TablerIcon
                  name="plus"
                  size={12}
                  color={accent}
                  strokeWidth={2.8}
                />
                <Text style={[styles.ownerAddText, {color: accent}]}>
                  إضافة صفّ
                </Text>
              </Pressable>
              <Text style={[styles.ownerHint, {color: c.dim}]}>
                تعديل مباشر داخل الصفوف
              </Text>
            </View>
          ) : null}
        </View>

        {!type ? (
          <EmptyState
            c={c}
            icon="device-mobile"
            title="اختر نوع القطعة"
            body="شاشات أو بطاريات أو زجاج — ثم ابحث باسم الموديل."
          />
        ) : poolLoading || remoteSearching ? (
          <View style={styles.center}>
            <ActivityIndicator color={accent} />
            <Text style={[styles.loadingText, {color: c.dim}]}>
              جارٍ تحميل التوافقات…
            </Text>
          </View>
        ) : shown.length === 0 ? (
          <EmptyState
            c={c}
            icon={query.trim().length >= MIN_QUERY ? 'search' : 'device-mobile'}
            title={
              !query.trim()
                ? 'ابحث باسم الموديل'
                : query.trim().length < MIN_QUERY
                  ? 'حرفان على الأقل'
                  : 'لا توجد نتائج'
            }
            body={
              !query.trim()
                ? isOwner
                  ? `اكتب اسم الموديل للبحث داخل ${meta?.label}. الصفوف لا تُعرض كلها.`
                  : `اكتب اسم الموديل للبحث داخل ${meta?.label}.`
                : query.trim().length < MIN_QUERY
                  ? `أكمل الكتابة — البحث يبدأ من حرفين في ${meta?.label}.`
                  : `لا توافق لـ«${query.trim()}» في ${meta?.label}. جرّب اسمًا أقصر أو راجع الشركة.`
            }
            action={
              query.trim()
                ? {label: 'مسح البحث', onPress: () => onChangeQuery('')}
                : undefined
            }
          />
        ) : (
          <FlatList
            key={`results-${resultCols}`}
            data={shown}
            keyExtractor={r => r.id}
            numColumns={resultCols}
            columnWrapperStyle={resultCols > 1 ? styles.resultRow : undefined}
            contentContainerStyle={[styles.list, desktop && styles.gridWide]}
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={
              <View style={styles.resultsHead}>
                <Text style={[styles.countNum, {color: c.text}]}>
                  {matches.length}
                </Text>
                <Text style={[styles.countLabel, {color: c.dim}]}>
                  {isOwner ? 'صفّ' : resultWord(matches.length)}
                </Text>
                <View style={{flex: 1}} />
                <View
                  style={[
                    styles.sortChip,
                    {backgroundColor: c.surface, borderColor: c.surface2},
                  ]}>
                  <TablerIcon
                    name="bolt"
                    size={10}
                    color={accent}
                    strokeWidth={2.2}
                  />
                  <Text style={[styles.sortText, {color: c.dim}]}>
                    الأقرب أولًا
                  </Text>
                </View>
              </View>
            }
            ListFooterComponent={
              matches.length > shown.length ? (
                <Text style={[styles.listNote, {color: c.dim}]}>
                  {`تُعرض الأولى ${shown.length} من ${matches.length} — أضف حرفًا أو رقمًا لتضييق البحث`}
                </Text>
              ) : undefined
            }
            renderItem={({item, index}) => (
              <ResultCard
                item={item}
                c={c}
                fill={resultCols > 1}
                query={query}
                rank={index}
                owner={
                  isOwner
                    ? {
                        saving,
                        onAddText: () => setTextDraft(item),
                        onEdit: () =>
                          setRowDraft({
                            mode: 'edit',
                            id: item.id,
                            models: item.models,
                            sub: item.sub || '',
                            type: item.type,
                          }),
                        onDelete: () => askDeleteRow(item),
                        onRemoveModel: m => askRemoveModel(item, m),
                      }
                    : undefined
                }
              />
            )}
          />
        )}
        {note ? (
          <Text style={[styles.note, {color: PX.danger}]}>{note}</Text>
        ) : null}
        {toast ? (
          <View style={styles.toastWrap} pointerEvents="none">
            <View style={[styles.toast, {backgroundColor: PX.ok}]}>
              <Text style={styles.toastText}>{toast}</Text>
            </View>
          </View>
        ) : null}

        <CompatRowModal
          visible={!!rowDraft}
          title={
            rowDraft?.mode === 'edit' ? 'تعديل صفّ توافق' : 'إضافة صفّ توافق'
          }
          initialModels={modelLines(rowDraft?.models || [])}
          initialSub={rowDraft?.sub || ''}
          initialType={rowDraft?.type || type || 'SCREEN'}
          types={ownerTypes.length ? ownerTypes : TYPES.map(t => t.key)}
          saving={saving}
          onCancel={() => setRowDraft(null)}
          onSave={v => void saveRowDraft(v)}
        />
        <CompatTextModal
          visible={!!textDraft}
          title="إضافة نصّ إلى الصفّ"
          saving={saving}
          onCancel={() => setTextDraft(null)}
          onSave={t => void addTextTo(t)}
        />
        <CompatConfirmModal
          visible={!!confirmDraft}
          title={confirmDraft?.title || ''}
          body={confirmDraft?.body || ''}
          confirmLabel={confirmDraft?.label}
          saving={saving}
          onCancel={() => setConfirmDraft(null)}
          onConfirm={() => void runConfirm()}
        />
      </View>
    )
  }

  return (
    <View style={[styles.root, {backgroundColor: c.bg}]}>
      <SupportFab bottom={24} />
      <View
        style={[
          styles.searchRow,
          {
            backgroundColor: c.surface,
            borderColor: filter.trim() ? accentColor() + '80' : c.surface2,
          },
        ]}>
        <TablerIcon
          name="search"
          size={16}
          color={filter.trim() ? accentColor() : c.dim}
          strokeWidth={2.2}
        />
        <TextInput
          accessibilityLabel="بحث عن شركة"
          accessibilityHint="يكتب جزءًا من اسم الشركة لتصفية القائمة"
          value={filter}
          onChangeText={setFilter}
          placeholder="ابحث عن شركة…"
          placeholderTextColor={c.dim}
          autoCorrect={false}
          autoCapitalize="none"
          style={[styles.searchInput, {color: c.text}]}
        />
        {filter ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="مسح البحث"
            hitSlop={8}
            onPress={() => setFilter('')}
            style={[styles.clearBtn, {backgroundColor: c.surface2}]}>
            <TablerIcon name="x" size={11} color={c.text} strokeWidth={3} />
          </Pressable>
        ) : null}
      </View>

      {loading && brands.length === 0 ? (
        <View style={styles.center}>
          <ActivityIndicator color={accentColor()} />
        </View>
      ) : error ? (
        <View style={styles.center}>
          <Text style={[styles.stateText, {color: PX.danger}]}>{error}</Text>
          <Pressable
            accessibilityRole="button"
            onPress={load}
            style={[styles.retry, {borderColor: accentColor()}]}>
            <Text style={{color: accentColor(), fontWeight: '800'}}>
              إعادة المحاولة
            </Text>
          </Pressable>
        </View>
      ) : (
        <FlatList
          key={`brands-${brandCols}`}
          data={visible}
          keyExtractor={b => b.id}
          numColumns={brandCols}
          contentContainerStyle={[styles.grid, desktop && styles.gridWide]}
          columnWrapperStyle={{gap: 12}}
          ListHeaderComponent={<AnnouncementsBanner />}
          renderItem={({item}) => (
            <PxPressable
              accessibilityRole="button"
              onPress={() => openBrand(item)}
              style={[
                styles.brandCard,
                {
                  width: cardW,
                  backgroundColor: c.surface,
                  borderColor: c.surface2,
                },
              ]}
              hoverStyle={styles.brandCardHover}>
              <View
                style={[
                  styles.logoWrap,
                  {
                    backgroundColor:
                      scheme === 'light' ? '#fff' : 'rgba(255,255,255,0.06)',
                    borderColor: c.dim + '22',
                  },
                ]}>
                <BrandLogo name={item.key || item.label} size={46} />
              </View>
              <Text
                style={[styles.brandName, {color: c.text}]}
                numberOfLines={1}>
                {item.name || item.label}
              </Text>
              {item.members && item.members.length > 0 ? (
                <View style={styles.memberChips}>
                  {item.members.slice(0, 2).map(m => (
                    <View
                      key={m}
                      style={[
                        styles.memberChip,
                        {
                          backgroundColor:
                            scheme === 'light'
                              ? '#fff'
                              : 'rgba(255,255,255,0.06)',
                          borderColor: c.dim + '2A',
                        },
                      ]}>
                      <BrandLogo name={m} size={12} />
                      <Text
                        style={[styles.memberChipText, {color: c.dim}]}
                        numberOfLines={1}>
                        {m}
                      </Text>
                    </View>
                  ))}
                  {item.members.length > 2 ? (
                    <View
                      style={[
                        styles.memberChip,
                        {
                          backgroundColor: PX.cyan + '18',
                          borderColor: PX.cyan + '55',
                        },
                      ]}>
                      <Text style={[styles.memberChipText, {color: PX.cyan}]}>
                        {`+${item.members.length - 2}`}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </PxPressable>
          )}
        />
      )}
    </View>
  )
}

interface OwnerActions {
  saving: boolean
  onAddText: () => void
  onEdit: () => void
  onDelete: () => void
  onRemoveModel: (model: string) => void
}

function ResultCard({
  item,
  c,
  query,
  owner,
  fill,
  rank,
}: {
  item: CompatResult
  c: ReturnType<typeof palette>
  query: string
  owner?: OwnerActions
  /** داخل شبكة الحاسوب: تتقاسم البطاقات عرض الصف. */
  fill?: boolean
  /** ترتيب البطاقة في النتائج — الأولى تُوسم «الأقرب». */
  rank?: number
}) {
  const meta = typeMeta(item.type)
  /*
   * أثناء البحث تُعرض الموديلات المطابقة وحدها: الصفّ يجمع موديلات كثيرة،
   * فإظهارها كلها كان يجعل نتيجة «smart 5» تبدو كأنها كل أجهزة سمارت.
   * الزر «N أخرى» يفتح بقية الصفّ لمن يريد رؤيتها.
   */
  const {shown: chips, hidden} = useMemo(
    () =>
      owner ? {shown: item.models, hidden: 0} : matchingModels(item, query),
    [item, query, owner],
  )
  const [expanded, setExpanded] = useState(false)
  useEffect(() => {
    setExpanded(false)
  }, [query])
  const visibleChips = expanded ? item.models : chips
  const searching = query.trim().length >= MIN_QUERY
  return (
    <View
      style={[
        styles.card,
        fill && styles.resultCardFill,
        {
          backgroundColor: c.surface,
          borderColor: c.surface2,
          borderStartColor: meta.color,
        },
      ]}>
      <View style={styles.cardTop}>
        <View
          style={[
            styles.cardType,
            {
              backgroundColor: meta.color + '18',
              borderColor: meta.color + '3A',
            },
          ]}>
          <TablerIcon
            name={meta.icon}
            size={11}
            color={meta.color}
            strokeWidth={2.2}
          />
          <Text style={[styles.cardTypeText, {color: meta.color}]}>
            {meta.label}
          </Text>
        </View>
        {item.sub ? (
          <Highlight
            text={item.sub}
            query={query}
            style={[styles.subText, {color: c.text}]}
          />
        ) : null}
        <View style={{flex: 1}} />
        {searching && rank === 0 ? (
          <View
            style={[
              styles.bestBadge,
              {
                backgroundColor: meta.color + '1A',
                borderColor: meta.color + '55',
              },
            ]}>
            <TablerIcon
              name="star"
              size={9}
              color={meta.color}
              strokeWidth={2.4}
            />
            <Text style={[styles.bestText, {color: meta.color}]}>الأقرب</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.chips}>
        {visibleChips.map((m, i) => {
          const lead = searching && i === 0
          return (
            <View
              key={`${m}-${i}`}
              style={[
                styles.chip,
                lead
                  ? {
                      backgroundColor: meta.color + '24',
                      borderColor: meta.color + '70',
                    }
                  : {
                      backgroundColor: 'transparent',
                      borderColor: meta.color + '33',
                    },
              ]}>
              <Highlight
                text={m}
                query={query}
                style={[
                  styles.chipText,
                  lead && styles.chipTextLead,
                  {color: meta.color},
                ]}
              />
              {owner ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`حذف ${m} من الصفّ`}
                  accessibilityHint="يُحذف هذا النصّ وحده من الصفّ"
                  disabled={owner.saving}
                  onPress={() => owner.onRemoveModel(m)}
                  style={styles.chipX}>
                  <Text style={[styles.chipXText, {color: meta.color}]}>×</Text>
                </Pressable>
              ) : null}
            </View>
          )
        })}
        {!expanded && hidden > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`إظهار ${hidden} موديلًا آخر في هذا الصفّ`}
            onPress={() => setExpanded(true)}
            style={[
              styles.moreBtn,
              {backgroundColor: c.bg, borderColor: c.surface2},
            ]}>
            <TablerIcon name="plus" size={10} color={c.dim} strokeWidth={2.6} />
            <Text style={[styles.moreText, {color: c.dim}]}>
              {`${hidden} أخرى`}
            </Text>
          </Pressable>
        ) : null}
      </View>
      {owner ? (
        <View style={styles.ownerRow}>
          <Pressable
            accessibilityRole="button"
            disabled={owner.saving}
            onPress={owner.onAddText}
            style={styles.ownerBtn}>
            <Text style={[styles.ownerBtnText, {color: meta.color}]}>
              ＋ إضافة نصّ
            </Text>
          </Pressable>
          <View style={{flex: 1}} />
          <Pressable
            accessibilityRole="button"
            disabled={owner.saving}
            onPress={owner.onEdit}
            style={styles.ownerBtn}>
            <Text style={[styles.ownerBtnText, {color: PX.cyan}]}>تعديل</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={owner.saving}
            onPress={owner.onDelete}
            style={styles.ownerBtn}>
            <Text style={[styles.ownerBtnText, {color: PX.danger}]}>حذف</Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  )
}

function Highlight({
  text,
  query,
  style,
}: {
  text: string
  query: string
  style: import('react-native').StyleProp<import('react-native').TextStyle>
}) {
  const parts = useMemo(() => highlightParts(text, query), [text, query])
  return (
    <Text style={style}>
      {parts.map((p, i) =>
        p.hit ? (
          <Text key={i} style={{color: '#22C55E', fontWeight: '900'}}>
            {p.t}
          </Text>
        ) : (
          <Text key={i}>{p.t}</Text>
        ),
      )}
    </Text>
  )
}

function EmptyState({
  c,
  icon,
  title,
  body,
  action,
}: {
  c: ReturnType<typeof palette>
  icon: TablerName
  title: string
  body: string
  action?: {label: string; onPress: () => void}
}) {
  return (
    <View style={styles.emptyWrap}>
      <View
        style={[
          styles.emptyIcon,
          {backgroundColor: c.surface, borderColor: c.surface2},
        ]}>
        <TablerIcon name={icon} size={24} color={c.dim} strokeWidth={1.8} />
      </View>
      <Text style={[styles.emptyTitle, {color: c.text}]}>{title}</Text>
      <Text style={[styles.emptyBody, {color: c.dim}]}>{body}</Text>
      {action ? (
        <Pressable
          accessibilityRole="button"
          onPress={action.onPress}
          style={[styles.emptyAction, {borderColor: accentColor()}]}>
          <Text style={[styles.emptyActionText, {color: accentColor()}]}>
            {action.label}
          </Text>
        </Pressable>
      ) : null}
    </View>
  )
}

/** صيغة الجمع العربية للعدد المعروض بجانب النتائج. */
function resultWord(n: number) {
  if (n >= 3 && n <= 10) return 'نتائج'
  return 'نتيجة'
}

const styles = StyleSheet.create({
  root: {flex: 1},

  /* ---------- قائمة الشركات ---------- */
  searchRow: {
    marginHorizontal: 14,
    marginTop: 12,
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minHeight: 48,
  },
  searchInput: {paddingVertical: 12, fontSize: 14, flex: 1},
  grid: {padding: 14, paddingBottom: 40, gap: 12},
  brandCard: {
    borderRadius: 20,
    borderWidth: 1,
    padding: 12,
    alignItems: 'center',
  },
  brandCardHover: {
    transform: [{translateY: -2}],
    shadowColor: '#000',
    shadowOpacity: 0.18,
    shadowRadius: 10,
    shadowOffset: {width: 0, height: 6},
    elevation: 4,
  },
  logoWrap: {
    width: 62,
    height: 62,
    borderRadius: 18,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandName: {fontSize: 12.5, fontWeight: '800', marginTop: 8},
  memberChips: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 6,
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  memberChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 5,
    paddingVertical: 2,
  },
  memberChipText: {fontSize: 8.5, fontWeight: '800'},

  /* ---------- شاشة البحث داخل الشركة ---------- */
  detailTop: {paddingHorizontal: 14, paddingBottom: 10, gap: 10},
  titleRow: {flexDirection: 'row', alignItems: 'center', gap: 10},
  backBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandTile: {
    width: 40,
    height: 40,
    borderRadius: 13,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleTexts: {flex: 1, minWidth: 0, gap: 2},
  brandTitle: {fontSize: 18, fontWeight: '900', letterSpacing: 0.2},
  brandSub: {fontSize: 11.5, fontWeight: '600'},

  segmented: {
    flexDirection: 'row',
    gap: 6,
    padding: 4,
    borderRadius: 16,
    borderWidth: 1,
  },
  segment: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 9,
    paddingHorizontal: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  segmentText: {fontSize: 11.5, fontWeight: '700'},

  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 8,
    minHeight: 52,
    borderRadius: 16,
    borderWidth: 1.5,
    shadowRadius: 14,
    shadowOffset: {width: 0, height: 6},
    elevation: 0,
  },
  searchBadge: {
    width: 34,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearBtn: {
    width: 24,
    height: 24,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },

  suggestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexWrap: 'wrap',
  },
  suggestLabel: {fontSize: 11, fontWeight: '700'},
  suggestChip: {
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 4,
    maxWidth: 150,
  },
  suggestText: {fontSize: 11.5, fontWeight: '600'},

  ownerBar: {flexDirection: 'row', alignItems: 'center', gap: 8},
  ownerAdd: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  ownerAddText: {fontSize: 12, fontWeight: '800'},
  ownerHint: {fontSize: 10.5},

  resultsHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
    marginBottom: 4,
  },
  countNum: {fontSize: 20, fontWeight: '900'},
  countLabel: {fontSize: 12, fontWeight: '700'},
  sortChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
    alignSelf: 'center',
  },
  sortText: {fontSize: 10, fontWeight: '700'},

  list: {paddingHorizontal: 14, paddingTop: 4, gap: 10, paddingBottom: 40},
  resultRow: {gap: 10},
  gridWide: {alignSelf: 'center', width: '100%', maxWidth: PX_MAX_CONTENT},

  card: {
    borderRadius: 16,
    borderWidth: 1,
    borderStartWidth: 3,
    paddingHorizontal: 12,
    paddingVertical: 11,
    gap: 9,
  },
  resultCardFill: {flex: 1},
  cardTop: {flexDirection: 'row', alignItems: 'center', gap: 7},
  cardType: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  cardTypeText: {fontSize: 9.5, fontWeight: '800'},
  subText: {fontSize: 12.5, fontWeight: '800', flexShrink: 1},
  bestBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  bestText: {fontSize: 9.5, fontWeight: '800'},

  chips: {flexDirection: 'row', flexWrap: 'wrap', gap: 6},
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 9,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  chipText: {fontSize: 12, fontWeight: '600'},
  chipTextLead: {fontWeight: '900'},
  chipX: {paddingHorizontal: 4, paddingVertical: 1},
  chipXText: {fontSize: 13, fontWeight: '900'},
  moreBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderRadius: 9,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  moreText: {fontSize: 11, fontWeight: '700'},

  ownerRow: {flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 2},
  ownerBtn: {paddingHorizontal: 6, paddingVertical: 4},
  ownerBtnText: {fontSize: 11.5, fontWeight: '800'},

  emptyWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    paddingVertical: 40,
    gap: 10,
  },
  emptyIcon: {
    width: 62,
    height: 62,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 2,
  },
  emptyTitle: {fontSize: 15.5, fontWeight: '900', textAlign: 'center'},
  emptyBody: {
    fontSize: 12.5,
    lineHeight: 19,
    textAlign: 'center',
    maxWidth: 420,
  },
  emptyAction: {
    marginTop: 6,
    borderRadius: 999,
    borderWidth: 1.5,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  emptyActionText: {fontSize: 12.5, fontWeight: '800'},

  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    padding: 24,
  },
  loadingText: {fontSize: 12.5, fontWeight: '600'},
  stateText: {fontSize: 14, textAlign: 'center'},
  retry: {
    marginTop: 10,
    borderRadius: 999,
    borderWidth: 1.5,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },

  note: {textAlign: 'center', padding: 10, fontSize: 13},
  listNote: {fontSize: 12, textAlign: 'center', paddingVertical: 12},
  toastWrap: {
    position: 'absolute',
    bottom: 24,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  toast: {borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8},
  toastText: {color: '#04121A', fontSize: 12.5, fontWeight: '900'},
})
