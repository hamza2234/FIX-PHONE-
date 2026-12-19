import {useCallback, useEffect, useMemo, useState} from 'react'
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import {useSafeAreaInsets} from 'react-native-safe-area-context'

import {useTheme} from '#/alf'
import {
  getFileToken,
  hydrateSchemBrands,
  listAllSchematics,
  listSchemBrands,
  peekSchemBrands,
  type SchematicFile,
  type SchemBrand,
} from '#/features/phonex/api'
import {BrandLogo} from '#/features/phonex/BrandLogo'
import {PX_MAX_CONTENT, usePxLayout} from '#/features/phonex/layout'
import {SchematicViewer} from '#/features/phonex/SchematicViewer'
import {SupportFab} from '#/features/phonex/SupportFab'
import {PxPressable} from '#/features/phonex/PxPressable'
import {accentColor, palette, PX} from '#/features/phonex/theme'

/**
 * صيغ بديلة لمفتاح الملف: بعض الملفات فُهرست بأسماء مُرمَّزة (مسافات أو حروف
 * عربية بصيغة %XX) فيعود الخادم بـ«غير موجود» رغم وجودها. نجرب المفكوك أولًا.
 */
function keyVariantsFor(key: string): string[] {
  const out = [key]
  if (key.includes('%')) {
    try {
      const dec = decodeURIComponent(key)
      if (dec && dec !== key) out.push(dec)
    } catch {
      /* ترميز تالف: نبقى على المفتاح الأصلي. */
    }
  }
  return out
}

const NAMES: Record<string, string> = {
  APPLE: 'Apple',
  XIAOMI: 'Xiaomi',
  SAMSUNG: 'Samsung',
  HUAWEI: 'Huawei',
  OPPO: 'Oppo',
  VIVO: 'Vivo',
  REALME: 'Realme',
  INFINIX: 'Infinix',
  TECNO: 'Tecno',
  NOKIA: 'Nokia',
  ONEPLUS: 'OnePlus',
  LENOVO: 'Lenovo',
  ITEL: 'Itel',
  HONOR: 'Honor',
  REDMI: 'Redmi',
  POCO: 'Poco',
  MI: 'Mi',
  CLEAN: 'Clean',
}

function prettyBrand(key: string): string {
  return NAMES[key.toUpperCase()] || key
}

/**
 * R2 keys look like `BRAND/DEVICE MODEL/HARDWARE SOLUTION/file.pdf`.
 * The original app shows them as brand -> device -> solution folder -> files.
 */
function pathParts(key: string): {
  device: string
  category: string
  name: string
} {
  const parts = key.split('/')
  const name = parts[parts.length - 1] || key
  const device = parts.length > 1 ? parts[1] : 'أخرى'
  const category = parts.length > 2 ? parts[2] : 'ملفات'
  return {device, category, name}
}

function countBy(
  files: SchematicFile[],
  pick: (f: SchematicFile) => string,
): Array<{name: string; count: number}> {
  const m = new Map<string, number>()
  for (const f of files) {
    const k = pick(f)
    m.set(k, (m.get(k) || 0) + 1)
  }
  return Array.from(m, ([name, count]) => ({name, count})).sort((a, b) =>
    a.name.localeCompare(b.name),
  )
}

export function SchematicsScreen({
  did,
  accessJwt,
  handle,
  onDetailChange,
}: {
  did: string
  accessJwt: string
  handle?: string
  /** يبلّغ الحاوية عند الدخول لشركة كي تُخفي الشريط العلوي. */
  onDetailChange?: (inDetail: boolean) => void
}) {
  const scheme = useTheme().name
  const c = palette(scheme)
  const {desktop, brandCols, cardW} = usePxLayout()

  const insets = useSafeAreaInsets()
  const [brands, setBrands] = useState<SchemBrand[]>(() => peekSchemBrands())
  const [filter, setFilter] = useState('')
  const [loading, setLoading] = useState(() => peekSchemBrands().length === 0)
  const [error, setError] = useState<string | null>(null)

  const [selected, setSelected] = useState<SchemBrand | null>(null)

  useEffect(() => {
    onDetailChange?.(!!selected)
  }, [selected, onDetailChange])

  useEffect(() => {
    return () => onDetailChange?.(false)
  }, [onDetailChange])

  const [files, setFiles] = useState<SchematicFile[]>([])
  const [, setTotal] = useState(0)
  const [device, setDevice] = useState<string | null>(null)
  const [category, setCategory] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [viewerUrl, setViewerUrl] = useState<string | null>(null)
  const [viewerKind, setViewerKind] = useState('')
  const [viewerTitle, setViewerTitle] = useState('')
  const [viewerKey, setViewerKey] = useState<string | null>(null)
  const [keyVariants, setKeyVariants] = useState<string[]>([])
  const [opening, setOpening] = useState(false)

  const loadBrands = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setBrands(await listSchemBrands(did, accessJwt))
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'تعذّر تحميل الشركات')
    } finally {
      setLoading(false)
    }
  }, [did, accessJwt])

  useEffect(() => {
    void hydrateSchemBrands().then(list => {
      if (list.length) setBrands(list)
    })
    void loadBrands()
  }, [loadBrands])

  const visible = useMemo(() => {
    const f = filter.trim().toLowerCase()
    if (!f) return brands
    return brands.filter(b => prettyBrand(b.key).toLowerCase().includes(f))
  }, [brands, filter])

  const devices = useMemo(() => {
    const all = countBy(files, f => pathParts(f.id).device)
    const q = query.trim().toLowerCase()
    return q ? all.filter(d => d.name.toLowerCase().includes(q)) : all
  }, [files, query])

  const categories = useMemo(
    () =>
      device
        ? countBy(
            files.filter(f => pathParts(f.id).device === device),
            f => pathParts(f.id).category,
          )
        : [],
    [files, device],
  )

  const categoryFiles = useMemo(
    () =>
      device && category
        ? files.filter(f => {
            const p = pathParts(f.id)
            return p.device === device && p.category === category
          })
        : [],
    [files, device, category],
  )

  const openBrand = async (b: SchemBrand) => {
    setSelected(b)
    setFiles([])
    setTotal(0)
    setDevice(null)
    setCategory(null)
    setQuery('')
    setNote(null)
    setBusy(true)
    try {
      const r = await listAllSchematics(did, accessJwt, b.key)
      setFiles(r.files)
      setTotal(r.total)
    } catch (e: unknown) {
      setNote(e instanceof Error ? e.message : 'تعذّر التحميل')
    } finally {
      setBusy(false)
    }
  }

  const search = (q: string) => {
    setQuery(q)
    setDevice(null)
    setCategory(null)
  }

  /*
   * زر الرجوع في أندرويد كان يُغلق التطبيق لأن المستويات (شركة/مجلد/ملف) حالة
   * داخلية لا مسارات. نلتقط الرجوع ونصعد مستوى واحدًا في كل ضغطة.
   */
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (viewerUrl) {
        setViewerUrl(null)
        return true
      }
      if (category) {
        setCategory(null)
        return true
      }
      if (device) {
        setDevice(null)
        return true
      }
      if (selected) {
        setSelected(null)
        return true
      }
      return false
    })
    return () => sub.remove()
  }, [viewerUrl, category, device, selected])

  const back = () => {
    if (category) {
      setCategory(null)
      return
    }
    if (device) {
      setDevice(null)
      return
    }
    setSelected(null)
  }

  const openFile = async (key: string) => {
    const p = pathParts(key)
    setViewerKey(key)
    setKeyVariants(keyVariantsFor(key))
    setViewerTitle(`${p.device} · ${p.category}`)
    setNote(null)
    setOpening(true)
    try {
      const t = await getFileToken(did, accessJwt, key)
      setViewerKind(t.ext)
      setViewerUrl(t.url)
    } catch (e: unknown) {
      setNote(e instanceof Error ? e.message : 'تعذّر فتح الملف')
    } finally {
      setOpening(false)
    }
  }

  if (selected) {
    const isSearch = !!query.trim()
    const items: Array<{name: string; count: number} | SchematicFile> = !device
      ? devices
      : !category
        ? categories
        : categoryFiles

    return (
      <View
        style={[
          styles.root,
          {backgroundColor: c.bg, paddingTop: insets.top + 4},
        ]}>
        <SupportFab bottom={24} />
        <View style={styles.detailHeader}>
          <Pressable accessibilityRole="button" onPress={back}>
            <Text style={[styles.backText, {color: accentColor()}]}>
              ‹ رجوع
            </Text>
          </Pressable>
          <View style={styles.detailTitleRow}>
            <BrandLogo name={selected.key} size={34} />
            <View style={{flex: 1}}>
              <Text
                style={[styles.detailTitle, {color: c.text}]}
                numberOfLines={1}>
                {prettyBrand(selected.key)}
              </Text>
              <Text
                style={[styles.detailSub, {color: c.dim}]}
                numberOfLines={1}>
                {isSearch
                  ? `نتائج البحث · ${items.length}`
                  : device
                    ? `${device}${category ? ` / ${category}` : ''}`
                    : 'اختر جهازًا'}
              </Text>
            </View>
          </View>
        </View>

        <View
          style={[
            styles.searchRow,
            {backgroundColor: c.surface, borderColor: c.surface2},
          ]}>
          <TextInput
            accessibilityLabel="Text input field"
            accessibilityHint="ابحث عن جهاز أو قسم داخل الشركة"
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={() => search(query)}
            placeholder={`ابحث داخل ${prettyBrand(selected.key)}…`}
            placeholderTextColor={c.dim}
            style={[styles.searchInput, {color: c.text}]}
          />
          <Pressable
            accessibilityRole="button"
            onPress={() => search(query)}
            style={[styles.searchBtn, {backgroundColor: accentColor()}]}>
            <Text style={styles.searchBtnText}>بحث</Text>
          </Pressable>
        </View>

        {busy ? (
          <View style={styles.center}>
            <ActivityIndicator color={accentColor()} />
          </View>
        ) : (
          <FlatList
            data={items}
            keyExtractor={it => ('id' in it ? it.id : it.name)}
            contentContainerStyle={[styles.list, desktop && styles.gridWide]}
            ListEmptyComponent={
              <Text style={[styles.empty, {color: c.dim}]}>لا توجد نتائج.</Text>
            }
            renderItem={({item}) => {
              if ('count' in item) {
                return (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      if (!device) setDevice(item.name)
                      else setCategory(item.name)
                      setQuery('')
                    }}
                    style={[
                      styles.fileCard,
                      {backgroundColor: c.surface, borderColor: c.surface2},
                    ]}>
                    <View
                      style={[
                        styles.folderIcon,
                        {backgroundColor: accentColor() + '1A'},
                      ]}>
                      <Text style={{fontSize: 20}}>📁</Text>
                    </View>
                    <View style={{flex: 1}}>
                      <Text
                        style={[styles.fileName, {color: c.text}]}
                        numberOfLines={2}>
                        {item.name}
                      </Text>
                      <Text style={[styles.fileSub, {color: c.dim}]}>
                        {item.count} ملف
                      </Text>
                    </View>
                    <Text
                      style={{
                        color: accentColor(),
                        fontSize: 22,
                        fontWeight: '800',
                      }}>
                      ›
                    </Text>
                  </Pressable>
                )
              }
              const p = pathParts(item.id)
              return (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => openFile(item.id)}
                  style={[
                    styles.fileCard,
                    {backgroundColor: c.surface, borderColor: c.surface2},
                  ]}>
                  <View
                    style={[styles.badge, {backgroundColor: accentColor()}]}>
                    <Text style={styles.badgeText}>PDF</Text>
                  </View>
                  <View style={{flex: 1}}>
                    <Text
                      style={[styles.fileName, {color: c.text}]}
                      numberOfLines={2}>
                      {p.name}
                    </Text>
                    <Text
                      style={[styles.fileSub, {color: c.dim}]}
                      numberOfLines={1}>
                      {p.device} / {p.category}
                    </Text>
                  </View>
                  <View style={[styles.openBtn, {borderColor: accentColor()}]}>
                    <Text
                      style={{
                        color: accentColor(),
                        fontWeight: '800',
                        fontSize: 12.5,
                      }}>
                      فتح
                    </Text>
                  </View>
                </Pressable>
              )
            }}
          />
        )}
        {note ? (
          <Text style={[styles.note, {color: PX.danger}]}>{note}</Text>
        ) : null}
        {opening ? (
          <View style={styles.opening}>
            <ActivityIndicator color={accentColor()} />
            <Text style={[styles.openingText, {color: c.dim}]}>
              جارٍ فتح المخطط…
            </Text>
          </View>
        ) : null}
        <SchematicViewer
          visible={!!viewerUrl}
          url={viewerUrl ?? ''}
          kind={viewerKind}
          title={viewerTitle}
          /*
           * علامة مائية شفافة تحمل هوية من فتح الملف وتاريخه: لا تمنع النسخ
           * لكنها تجعل أي تسريب منسوبًا لصاحبه، فيمتنع المشترك عن التوزيع.
           */
          watermark={`${handle ? '@' + handle : did.slice(0, 12)} · ${new Date().toISOString().slice(0, 10)}`}
          fileKey={viewerKey ?? ''}
          onClose={() => setViewerUrl(null)}
          onReloadUrl={async (variant: number) => {
            const key = keyVariants[variant] ?? keyVariants[0]
            if (!key) throw new Error('no key')
            const t = await getFileToken(did, accessJwt, key)
            return t.url
          }}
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
          accessibilityLabel="Text input field"
          accessibilityHint="فلترة قائمة الشركات بالاسم"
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
            onPress={loadBrands}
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
          keyExtractor={b => b.key}
          numColumns={brandCols}
          contentContainerStyle={[styles.grid, desktop && styles.gridWide]}
          columnWrapperStyle={{gap: 12}}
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
                <BrandLogo name={item.key} size={46} />
              </View>
              <Text
                style={[styles.brandName, {color: c.text}]}
                numberOfLines={1}>
                {prettyBrand(item.key)}
              </Text>
            </PxPressable>
          )}
        />
      )}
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
    flexDirection: 'row',
    alignItems: 'center',
  },
  searchInput: {flex: 1, paddingVertical: 12, fontSize: 14},
  searchBtn: {borderRadius: PX.r.sm, paddingHorizontal: 16, paddingVertical: 9},
  searchBtnText: {color: '#fff', fontWeight: '800', fontSize: 12.5},
  gridWide: {alignSelf: 'center', width: '100%', maxWidth: PX_MAX_CONTENT},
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
  brandMembers: {fontSize: 9.5, fontWeight: '600', marginTop: 3},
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
  detailSub: {fontSize: 12, marginTop: 2},
  list: {padding: 14, gap: 10, paddingBottom: 30},
  empty: {textAlign: 'center', marginTop: 40, fontSize: 13.5},
  fileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: PX.r.md,
    borderWidth: 1,
    padding: 14,
  },
  folderIcon: {
    width: 40,
    height: 40,
    borderRadius: PX.r.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badge: {borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4},
  badgeText: {color: '#fff', fontSize: 10, fontWeight: '800'},
  fileName: {fontSize: 14, fontWeight: '700'},
  fileSub: {fontSize: 11.5, marginTop: 3},
  openBtn: {
    borderWidth: 1.4,
    borderRadius: PX.r.sm,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  note: {textAlign: 'center', padding: 10, fontSize: 13},
  opening: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: '#00000055',
  },
  openingText: {fontSize: 13, fontWeight: '700'},
})
