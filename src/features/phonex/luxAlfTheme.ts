import {themes as alfThemes, type Theme, type ThemeName} from '@bsky.app/alf'

/**
 * ثيم «فخم»: ذهبي + بنفسجي يعم كل شاشات التطبيق عبر ALF.
 * اسم الثيم يبقى 'dark' كي تعمل كل منطق الوضع الليلي كما هو،
 * لكن الألوان (الخلفيات، النصوص، الحدود، اللون الأساسي) تُستبدل بالكامل.
 */
const base = alfThemes.dark

export const LUX = {
  bg: '#0B0713',
  surface: '#171026',
  surface2: '#251A3C',
  surface3: '#2E2049',
  border: '#3D2C56',
  text: '#F5EDD8',
  dim: '#A797C4',
  gold: '#D4A437',
  goldSoft: '#E7BE55',
  purple: '#A855F7',
  purpleDeep: '#6B21A8',
} as const

export const luxAlfTheme: Theme = {
  ...base,
  // اسم مستقل كي تتبعه ألوان شاشات فون إكس؛ كل فحوص الوضع الليلي في التطبيق
  // تتحقق من 'light' فقط، لذا لا يتأثر أي منطق آخر.
  name: 'lux' as ThemeName,
  palette: {
    ...base.palette,
    contrast_0: '#08040E',
    contrast_25: '#0F0A19',
    contrast_50: '#140E22',
    contrast_100: '#1A1230',
    contrast_200: '#221840',
    contrast_300: '#2B1E4E',
    contrast_400: '#352659',
    contrast_500: '#402E6A',
    contrast_600: '#503A80',
    contrast_700: '#664C9A',
    contrast_800: '#8A6DB5',
    contrast_900: '#B29AD3',
    contrast_950: '#CCBCE5',
    contrast_975: '#E4DAF4',
    contrast_1000: '#F7F2FF',
    primary_25: '#FFFBEF',
    primary_50: '#FDF3D6',
    primary_100: '#F8E6AC',
    primary_200: '#F0D27E',
    primary_300: '#E7BE55',
    primary_400: '#DDB043',
    primary_500: '#D4A437',
    primary_600: '#C08F26',
    primary_700: '#9E731D',
    primary_800: '#7A5715',
    primary_900: '#573D0E',
    primary_950: '#382607',
    primary_975: '#221704',
    pink: '#C084FC',
    like: '#C084FC',
    yellow: '#E7BE55',
  },
  atoms: {
    ...base.atoms,
    bg: {backgroundColor: LUX.bg},
    bg_contrast_25: {backgroundColor: '#120C1E'},
    bg_contrast_50: {backgroundColor: '#171026'},
    bg_contrast_100: {backgroundColor: '#1D1430'},
    bg_contrast_200: {backgroundColor: '#251A3C'},
    bg_contrast_300: {backgroundColor: '#2E2049'},
    bg_contrast_400: {backgroundColor: '#392857'},
    bg_contrast_500: {backgroundColor: '#463264'},
    bg_contrast_600: {backgroundColor: '#553D76'},
    bg_contrast_700: {backgroundColor: '#6B4E8F'},
    bg_contrast_800: {backgroundColor: '#8B6FB0'},
    bg_contrast_900: {backgroundColor: '#B39BD1'},
    bg_contrast_950: {backgroundColor: '#CDBCE3'},
    bg_contrast_975: {backgroundColor: '#E3D9F2'},
    text: {color: LUX.text},
    text_link: {color: LUX.goldSoft},
    text_contrast_low: {color: LUX.dim},
    text_contrast_medium: {color: '#C9BCE0'},
    text_contrast_high: {color: '#EADFF7'},
    text_inverted: {color: '#140E1F'},
    border_contrast_low: {borderColor: '#2A1F3D'},
    border_contrast_medium: {borderColor: LUX.border},
    border_contrast_high: {borderColor: '#5B4380'},
  },
}
