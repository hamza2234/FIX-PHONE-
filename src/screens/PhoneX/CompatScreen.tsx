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
  useWindowDimensions,
  View,
} from 'react-native'
import {useSafeAreaInsets} from 'react-native-safe-area-context'

import {useTheme} from '#/alf'
import {AnnouncementsBanner} from '#/features/phonex/AnnouncementsBanner'
import {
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
  searchCompat,
} from '#/features/phonex/api'
import {BrandLogo} from '#/features/phonex/BrandLogo'
import {
  mergeModels,
  modelLines,
  removeModel,
  splitModelLines,
} from '#/features/phonex/compat-edit'
import {highlightParts, smartScore} from '#/features/phonex/search'
import {SupportFab} from '#/features/phonex/SupportFab'
import {TablerIcon} from '#/features/phonex/TablerIcons'
import {accentColor, palette, PX} from '#/features/phonex/theme'
import {
  CompatConfirmModal,
  CompatRowModal,
  CompatTextModal,
} from './CompatEditor'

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
  const {width} = useWindowDimensions()
  const cardW = (width - 28 - 24) / 3

  const [brands, setBrands] = useState<Brand[]>(() => peekBrands())
  const [filter, setFilter] = useState('')
  const [loading, setLoading] = useState(() => peekBrands().length === 0)
  const [error, setError] = useState<string | null>(null)

  const [selected, setSelected] = useState<Brand | null>(null)
  const [type, setType] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [pool, setPool] = useState<CompatResult[]>([])
  const poolRef = useRef<Map<string, CompatResult[]>>(new Map())
  // نتائج البحث من الخادم: يبحث في كل سجلات الشركة لا في أول 100 صف فقط.
  const [remote, setRemote] = useState<CompatResult[]>([])
  const [remoteTotal, setRemoteTotal] = useState(0)
  const remoteRef = useRef<
    Map<string, {results: CompatResult[]; total: number}>
  >(new Map())
  const [searching, setSearching] = useState(false)
  const [note, setNote] = useState<string | null>(null)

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

  const openBrand = (b: Brand) => {
    setSelected(b)
    setType('SCREEN')
    setQuery('')
    setPool([])
    setOwnerRecords([])
    setNote(null)
  }

  const ensurePool = useCallback(
    async (t: string) => {
      if (!selected) return
      const key = `${selected.file}|${t}`
      const cached = poolRef.current.get(key)
      if (cached) {
        setPool(cached)
        return
      }
      setSearching(true)
      setNote(null)
      try {
        const r = await searchCompat(
          did,
          accessJwt,
          '',
          selected.file.replace(/\.json$/i, ''),
          t,
        )
        poolRef.current.set(key, r.results)
        setPool(r.results)
      } catch (e: unknown) {
        setNote(e instanceof Error ? e.message : 'تعذّر البحث')
        setPool([])
      } finally {
        setSearching(false)
      }
    },
    [did, accessJwt, selected],
  )

  useEffect(() => {
    onDetailChange?.(!!selected)
  }, [selected, onDetailChange])

  useEffect(() => {
    return () => onDetailChange?.(false)
  }, [onDetailChange])

  useEffect(() => {
    if (selected && !type) void ensurePool('SCREEN')
  }, [selected, type, ensurePool])

  const selectType = (t: string) => {
    if (type === t) return
    setType(t)
    setQuery('')
    setPool([])
    void ensurePool(t)
  }

  const onChangeQuery = (v: string) => {
    setQuery(v)
  }

  /*
   * البحث على الخادم عند الكتابة (كما في فون إكس الأصلي). الاعتماد على صف
   * «البركة» المحمَّل بالاستعلام الفارغ كان يخفي كل سجل بعد أول 100، فيبدو
   * البحث بلا نتائج مع أن السجل موجود.
   */
  useEffect(() => {
    const q = query.trim()
    const file = selected?.file?.replace(/\.json$/i, '') ?? ''
    if (!type || !file || q.length < 2) {
      setRemote([])
      setRemoteTotal(0)
      return
    }
    const key = `${file}|${type}|${q}`
    const cached = remoteRef.current.get(key)
    if (cached) {
      setRemote(cached.results)
      setRemoteTotal(cached.total)
      return
    }
    let alive = true
    const timer = setTimeout(() => {
      if (!alive) return
      setSearching(true)
      searchCompat(did, accessJwt, q, file, type)
        .then(r => {
          if (!alive) return
          remoteRef.current.set(key, r)
          setRemote(r.results)
          setRemoteTotal(r.total)
          setNote(null)
        })
        .catch((e: unknown) => {
          if (!alive) return
          setRemote([])
          setRemoteTotal(0)
          setNote(e instanceof Error ? e.message : 'تعذّر البحث')
        })
        .finally(() => {
          if (alive) setSearching(false)
        })
    }, 350)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [query, type, selected, did, accessJwt])

  const results = useMemo(() => {
    const q = query.trim()
    if (!type || !q) return []
    // دمج نتائج الخادم مع المخزَّن محليًا: الخادم يطابق الموديلات فقط،
    // فالبحث المحلي يضيف تطابق النوع الفرعي واسم الشركة.
    const byId = new Map<string, CompatResult>()
    for (const r of remote) byId.set(r.id, r)
    for (const r of pool) if (!byId.has(r.id)) byId.set(r.id, r)
    const base = remote.length || pool.length ? [...byId.values()] : []
    const scored: Array<[number, CompatResult]> = []
    for (const r of base) {
      let best = 99
      for (const m of r.models) {
        const sc = smartScore(m, q)
        if (sc < best) best = sc
        if (best === 0) break
      }
      if (r.sub) best = Math.min(best, smartScore(r.sub, q))
      best = Math.min(best, smartScore(r.brand, q))
      if (best < 99) scored.push([best, r])
    }
    scored.sort((a, b) => a[0] - b[0])
    return scored.map(x => x[1])
  }, [pool, remote, query, type])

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

  const shown = useMemo(() => {
    if (!isOwner) return results
    const q = query.trim()
    if (!q) return ownerRecords
    const scored: Array<[number, CompatResult]> = []
    for (const r of ownerRecords) {
      let best = 99
      for (const m of r.models) {
        const sc = smartScore(m, q)
        if (sc < best) best = sc
        if (best === 0) break
      }
      if (r.sub) best = Math.min(best, smartScore(r.sub, q))
      best = Math.min(best, smartScore(r.brand, q))
      if (best < 99) scored.push([best, r])
    }
    scored.sort((a, b) => a[0] - b[0])
    return scored.map(x => x[1])
  }, [isOwner, results, ownerRecords, query])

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
    // نُبطل ذاكرة البحث العادي كي يرى المستخدم التغيير في أول بحث تالٍ.
    poolRef.current.clear()
    remoteRef.current.clear()
    setRemote([])
    setRemoteTotal(0)
  }, [])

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
            {backgroundColor: c.surface, borderColor: c.surface2},
          ]}>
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
            style={[styles.searchInput, {color: c.text}]}
          />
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
        ) : searching ? (
          <View style={styles.center}>
            <ActivityIndicator color={accentColor()} />
          </View>
        ) : shown.length === 0 ? (
          <Center
            color={c.dim}
            text={
              isOwner
                ? query.trim()
                  ? `لا توجد توافقات مطابقة في ${meta?.label}`
                  : `لا توجد صفوف في ${meta?.label} — أضف صفًّا من الأعلى`
                : query.trim().length < 2
                  ? `اكتب حرفين على الأقل للبحث داخل ${meta?.label}`
                  : `لا توجد توافقات مطابقة في ${meta?.label}`
            }
          />
        ) : (
          <FlatList
            data={shown}
            keyExtractor={r => r.id}
            contentContainerStyle={styles.list}
            ListHeaderComponent={
              <Text style={[styles.count, {color: c.dim}]}>
                {isOwner
                  ? `${shown.length} صفّ في ${meta?.label}`
                  : remoteTotal > shown.length
                    ? `عرض ${shown.length} من ${remoteTotal} نتيجة في ${meta?.label}`
                    : `${shown.length} نتيجة في ${meta?.label}`}
              </Text>
            }
            renderItem={({item}) => (
              <ResultCard
                item={item}
                c={c}
                query={query}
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
          data={visible}
          keyExtractor={b => b.id}
          numColumns={3}
          contentContainerStyle={styles.grid}
          columnWrapperStyle={{gap: 12}}
          ListHeaderComponent={<AnnouncementsBanner />}
          renderItem={({item}) => (
            <Pressable
              accessibilityRole="button"
              onPress={() => openBrand(item)}
              style={({pressed}) => [
                styles.brandCard,
                {
                  width: cardW,
                  backgroundColor: c.surface,
                  borderColor: c.surface2,
                  opacity: pressed ? 0.85 : 1,
                },
              ]}>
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
            </Pressable>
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
}: {
  item: CompatResult
  c: ReturnType<typeof palette>
  query: string
  owner?: OwnerActions
}) {
  const meta = typeMeta(item.type)
  return (
    <View
      style={[
        styles.resultCard,
        {
          backgroundColor: c.surface,
          borderColor: c.surface2,
          borderLeftColor: meta.color,
        },
      ]}>
      {item.sub ? (
        <View style={styles.subRow}>
          <View style={[styles.subBar, {backgroundColor: meta.color}]} />
          <Highlight
            text={item.sub}
            query={query}
            style={[styles.subText, {color: PX.cyan}]}
          />
        </View>
      ) : null}
      <View style={styles.chips}>
        {item.models.map((m, i) => (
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
    paddingHorizontal: 14,
  },
  searchInput: {paddingVertical: 12, fontSize: 14},
  grid: {padding: 14, paddingBottom: 30, gap: 12},
  brandCard: {
    borderRadius: PX.r.lg,
    borderWidth: 1,
    padding: 10,
    alignItems: 'center',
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
  count: {fontSize: 12.5, marginBottom: 4},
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
  note: {textAlign: 'center', padding: 10, fontSize: 13},
})
