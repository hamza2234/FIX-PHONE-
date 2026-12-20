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
import {TablerIcon} from '#/features/phonex/TablerIcons'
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
    return (
      <View
        style={[
          styles.root,
          {backgroundColor: c.bg, paddingTop: insets.top + 4},
        ]}>
        <SupportFab bottom={24} />
        <View style={styles.detailHeader}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setSelected(null)}>
            <Text style={[styles.backText, {color: accentColor()}]}>
              ‹ رجوع
            </Text>
          </Pressable>
          <View style={styles.detailTitleRow}>
            <BrandLogo name={selected.key || selected.label} size={34} />
            <Text style={[styles.detailTitle, {color: c.text}]}>
              {selected.name || selected.label}
            </Text>
          </View>
        </View>

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.typeRow}>
          {TYPES.map(t => {
            const active = type === t.key
            return (
              <Pressable
                accessibilityRole="button"
                key={t.key}
                onPress={() => selectType(t.key)}
                style={[
                  styles.typeChip,
                  {
                    backgroundColor: active ? t.color + '33' : c.surface,
                    borderColor: active ? t.color : c.dim + '2A',
                    borderWidth: active ? 1.5 : 1,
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
                    styles.typeLabel,
                    {color: active ? t.color : c.text},
                  ]}>
                  {t.label}
                </Text>
              </Pressable>
            )
          })}
        </ScrollView>

        <View
          style={[
            styles.searchRow,
            {
              backgroundColor: c.surface,
              borderColor: query.trim() ? accentColor() + '80' : c.surface2,
            },
          ]}>
          <TablerIcon
            name="search"
            size={17}
            color={query.trim() ? accentColor() : c.dim}
            strokeWidth={2}
          />
          <TextInput
            accessibilityLabel="بحث في التوافقات"
            accessibilityHint="اكتب موديل الجهاز، حرفان على الأقل"
            value={query}
            onChangeText={onChangeQuery}
            placeholder={
              meta ? `ابحث في ${meta.label}…` : 'اختر النوع أولًا ثم ابحث'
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
              style={styles.searchClear}>
              <TablerIcon name="x" size={14} color={c.dim} strokeWidth={2.5} />
            </Pressable>
          ) : null}
          {query.trim().length >= MIN_QUERY && matches.length ? (
            <Text style={[styles.searchCount, {color: c.dim}]}>
              {matches.length}
            </Text>
          ) : null}
        </View>

        {isOwner && type ? (
          <View style={styles.ownerBar}>
            <Pressable
              accessibilityRole="button"
              onPress={() =>
                setRowDraft({mode: 'add', models: [], sub: '', type})
              }
              style={[styles.ownerAdd, {borderColor: accentColor()}]}>
              <Text style={styles.ownerAddText}>＋ إضافة صفّ</Text>
            </Pressable>
            <Text style={[styles.ownerHint, {color: c.dim}]}>
              تعديل مباشر داخل الصفوف
            </Text>
          </View>
        ) : null}

        {!type ? (
          <Center
            color={c.dim}
            text="اختر نوع القطعة أولًا — شاشات أو بطاريات أو زجاج"
          />
        ) : poolLoading || remoteSearching ? (
          <View style={styles.center}>
            <ActivityIndicator color={accentColor()} />
          </View>
        ) : shown.length === 0 ? (
          <Center
            color={c.dim}
            text={
              !query.trim()
                ? isOwner
                  ? `اكتب اسم الموديل للبحث داخل ${meta?.label} — الصفوف لا تُعرض كلها`
                  : `اكتب اسم الموديل للبحث داخل ${meta?.label}`
                : query.trim().length < MIN_QUERY
                  ? `اكتب حرفين على الأقل للبحث في ${meta?.label}`
                  : `لا توجد توافقات مطابقة لـ«${query.trim()}» في ${meta?.label}`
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
            ListHeaderComponent={
              <View style={styles.resultsHead}>
                <Text style={[styles.count, {color: c.text}]}>
                  {isOwner
                    ? `${matches.length} صفّ`
                    : matches.length === 1
                      ? 'نتيجة واحدة'
                      : `${matches.length} نتيجة`}
                </Text>
                <Text style={[styles.countSub, {color: c.dim}]}>
                  {meta?.label}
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
                    color={accentColor()}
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
              ) : null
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
          {backgroundColor: c.surface, borderColor: c.surface2},
        ]}>
        <TextInput
          accessibilityLabel="بحث عن شركة"
          accessibilityHint="يكتب جزءًا من اسم الشركة لتصفية القائمة"
          value={filter}
          onChangeText={setFilter}
          placeholder="ابحث عن شركة…"
          placeholderTextColor={c.dim}
          style={[styles.searchInput, {color: c.text}]}
        />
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
   * الزر «+N أخرى» يفتح بقية الصفّ لمن يريد رؤيتها.
   */
  const {shown: chips, hidden} = useMemo(
    () =>
      owner
        ? {shown: item.models, hidden: 0}
        : matchingModels(item, query),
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
        styles.resultCard,
        fill && styles.resultCardFill,
        {
          backgroundColor: c.surface,
          borderColor: c.surface2,
          borderLeftColor: meta.color,
        },
      ]}>
      <View style={styles.cardHead}>
        <View
          style={[
            styles.cardIcon,
            {
              backgroundColor: meta.color + '22',
              borderColor: meta.color + '55',
            },
          ]}>
          <TablerIcon
            name={meta.icon}
            size={13}
            color={meta.color}
            strokeWidth={2}
          />
        </View>
        {item.sub ? (
          <Highlight
            text={item.sub}
            query={query}
            style={[styles.subText, {color: PX.cyan}]}
          />
        ) : (
          <Text
            numberOfLines={1}
            style={[styles.subText, {color: c.dim}]}>
            {meta.label}
          </Text>
        )}
        <View style={{flex: 1}} />
        {searching && rank === 0 ? (
          <View
            style={[
              styles.bestBadge,
              {
                backgroundColor: meta.color + '22',
                borderColor: meta.color + '66',
              },
            ]}>
            <TablerIcon name="star" size={9} color={meta.color} strokeWidth={2.4} />
            <Text style={[styles.bestText, {color: meta.color}]}>الأقرب</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.chips}>
        {visibleChips.map((m, i) => (
          <View
            key={`${m}-${i}`}
            style={[
              styles.chip,
              {
                backgroundColor: meta.color + '1F',
                borderColor: meta.color + '55',
              },
            ]}>
            <Highlight
              text={m}
              query={query}
              style={[styles.chipText, {color: meta.color}]}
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
        ))}
        {!expanded && hidden > 0 ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`إظهار ${hidden} موديلًا آخر في هذا الصفّ`}
            onPress={() => setExpanded(true)}
            style={[
              styles.chip,
              styles.chipMore,
              {borderColor: meta.color + '55'},
            ]}>
            <Text style={[styles.chipText, {color: meta.color}]}>
              {`+${hidden} أخرى`}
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

function Center({color, text}: {color: string; text: string}) {
  return (
    <View style={styles.center}>
      <Text style={[styles.stateText, {color}]}>{text}</Text>
    </View>
  )
}

const styles = StyleSheet.create({
  root: {flex: 1},
  searchRow: {
    marginHorizontal: 14,
    marginTop: 10,
    borderRadius: PX.r.md,
    borderWidth: 1,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchInput: {paddingVertical: 12, fontSize: 14, flex: 1},
  searchClear: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  searchCount: {
    fontSize: 12,
    fontVariant: ['tabular-nums'],
    paddingHorizontal: 2,
  },
  grid: {padding: 14, paddingBottom: 30, gap: 12},
  brandCard: {
    borderRadius: PX.r.lg,
    borderWidth: 1,
    padding: 10,
    alignItems: 'center',
  },
  /* على الحاسوب: البطاقة تصعد قليلًا ويتوهّج إطارها تحت المؤشر. */
  brandCardHover: {
    transform: [{translateY: -2}],
    shadowColor: '#000',
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: {width: 0, height: 4},
    elevation: 4,
  },
  logoWrap: {
    width: 64,
    height: 64,
    borderRadius: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
  },
  brandName: {fontSize: 12.5, fontWeight: '800', marginTop: 8},
  memberChips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 4,
    marginTop: 6,
  },
  memberChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 5,
    paddingVertical: 2,
    maxWidth: '100%',
  },
  memberChipText: {fontSize: 8.5, fontWeight: '800'},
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
  detailHeader: {paddingHorizontal: 14, paddingTop: 10, gap: 8},
  backText: {fontSize: 14, fontWeight: '800'},
  detailTitleRow: {flexDirection: 'row', alignItems: 'center', gap: 10},
  detailTitle: {fontSize: 18, fontWeight: '900'},
  typeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingTop: 8,
    paddingBottom: 2,
    height: 44,
    flexGrow: 0,
  },
  typeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    height: 32,
    borderRadius: 30,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 0,
  },
  typeLabel: {fontSize: 11.5, lineHeight: 15, fontWeight: '800'},
  list: {padding: 14, gap: 10, paddingBottom: 30},
  resultRow: {gap: 10},
  resultCardFill: {flex: 1},
  gridWide: {alignSelf: 'center', width: '100%', maxWidth: PX_MAX_CONTENT},
  ownerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingTop: 8,
  },
  ownerAdd: {
    borderWidth: 1.2,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  ownerAddText: {color: accentColor(), fontSize: 12.5, fontWeight: '800'},
  ownerHint: {fontSize: 11},
  ownerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 10,
  },
  ownerBtn: {paddingHorizontal: 8, paddingVertical: 4},
  ownerBtnText: {fontSize: 12, fontWeight: '800'},
  chipX: {paddingHorizontal: 4, paddingVertical: 1},
  chipXText: {fontSize: 13, fontWeight: '900'},
  toastWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 24,
    alignItems: 'center',
  },
  toast: {
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  toastText: {color: '#04121A', fontSize: 12.5, fontWeight: '900'},
  count: {fontSize: 13, fontWeight: '800'},
  countSub: {fontSize: 11.5},
  resultsHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    marginBottom: 6,
  },
  sortChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  sortText: {fontSize: 10.5, fontWeight: '700'},
  cardHead: {flexDirection: 'row', alignItems: 'center', gap: 7},
  cardIcon: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bestBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  bestText: {fontSize: 10, fontWeight: '800'},
  resultCard: {
    borderRadius: PX.r.md,
    borderWidth: 1,
    borderLeftWidth: 4,
    padding: 14,
    gap: 8,
  },
  subRow: {flexDirection: 'row', alignItems: 'center', gap: 7},
  subBar: {width: 3, height: 14, borderRadius: 2},
  subText: {fontSize: 12, fontWeight: '800'},
  chips: {flexDirection: 'row', flexWrap: 'wrap', gap: 7},
  chip: {
    borderRadius: 8,
    borderWidth: 1,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  chipText: {fontSize: 12, fontWeight: '700'},
  /* حبّة «+N أخرى»: بلا خلفية كي لا تُقرأ كموديل آخر مطابق. */
  chipMore: {borderStyle: 'dashed', backgroundColor: 'transparent'},
  listNote: {fontSize: 12, textAlign: 'center', paddingVertical: 12},
  note: {textAlign: 'center', padding: 10, fontSize: 13},
})
