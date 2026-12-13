import Svg, {Circle, Line, Path, Polyline, Rect} from 'react-native-svg'

export type TablerName =
  | 'home-2'
  | 'player-play'
  | 'tool'
  | 'cpu'
  | 'user'
  | 'search'
  | 'bell'
  | 'clock'
  | 'arrow-left'
  | 'chevron-right'
  | 'heart'
  | 'message'
  | 'repeat'
  | 'bookmark'
  | 'sparkles'
  | 'battery'
  | 'device-mobile'
  | 'shield-check'
  | 'settings'
  | 'bolt'
  | 'plus'
  | 'x'
  | 'trash'
  | 'download'
  | 'share-3'
  | 'external-link'
  | 'star'
  | 'check'
  | 'phone'

type Shape =
  | {t: 'p'; d: string}
  | {t: 'c'; cx: string; cy: string; r: string}
  | {t: 'r'; x: string; y: string; width: string; height: string; rx?: string}
  | {t: 'l'; x1: string; y1: string; x2: string; y2: string}
  | {t: 'pl'; points: string}

/** أيقونات Tabler (MIT) — مستوردة كما هي من tabler.io/icons، بدون رسم يدوي. */
const SHAPES: Record<TablerName, Shape[]> = {
  'home-2': [
    {t: 'p', d: 'M5 12l-2 0l9 -9l9 9l-2 0'},
    {t: 'p', d: 'M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-7'},
    {t: 'p', d: 'M10 12h4v4h-4z'},
  ],
  'player-play': [{t: 'p', d: 'M7 4v16l13 -8z'}],
  tool: [
    {
      t: 'p',
      d: 'M7 10h3v-3l-3.5 -3.5a6 6 0 0 1 8 8l6 6a2 2 0 0 1 -3 3l-6 -6a6 6 0 0 1 -8 -8l3.5 3.5',
    },
  ],
  cpu: [
    {
      t: 'p',
      d: 'M5 5m0 1a1 1 0 0 1 1 -1h12a1 1 0 0 1 1 1v12a1 1 0 0 1 -1 1h-12a1 1 0 0 1 -1 -1z',
    },
    {t: 'p', d: 'M9 9h6v6h-6z'},
    {t: 'p', d: 'M3 10h2'},
    {t: 'p', d: 'M3 14h2'},
    {t: 'p', d: 'M10 3v2'},
    {t: 'p', d: 'M14 3v2'},
    {t: 'p', d: 'M21 10h-2'},
    {t: 'p', d: 'M21 14h-2'},
    {t: 'p', d: 'M14 21v-2'},
    {t: 'p', d: 'M10 21v-2'},
  ],
  user: [
    {t: 'p', d: 'M8 7a4 4 0 1 0 8 0a4 4 0 0 0 -8 0'},
    {t: 'p', d: 'M6 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2'},
  ],
  search: [
    {t: 'p', d: 'M10 10m-7 0a7 7 0 1 0 14 0a7 7 0 1 0 -14 0'},
    {t: 'p', d: 'M21 21l-6 -6'},
  ],
  bell: [
    {
      t: 'p',
      d: 'M10 5a2 2 0 1 1 4 0a7 7 0 0 1 4 6v3a4 4 0 0 0 2 3h-16a4 4 0 0 0 2 -3v-3a7 7 0 0 1 4 -6',
    },
    {t: 'p', d: 'M9 17v1a3 3 0 0 0 6 0v-1'},
  ],
  clock: [
    {t: 'p', d: 'M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0'},
    {t: 'p', d: 'M12 7v5l3 3'},
  ],
  'arrow-left': [
    {t: 'p', d: 'M5 12l14 0'},
    {t: 'p', d: 'M5 12l6 6'},
    {t: 'p', d: 'M5 12l6 -6'},
  ],
  'chevron-right': [{t: 'p', d: 'M9 6l6 6l-6 6'}],
  heart: [
    {
      t: 'p',
      d: 'M19.5 12.572l-7.5 7.428l-7.5 -7.428a5 5 0 1 1 7.5 -6.566a5 5 0 1 1 7.5 6.572',
    },
  ],
  message: [
    {t: 'p', d: 'M8 9h8'},
    {t: 'p', d: 'M8 13h6'},
    {
      t: 'p',
      d: 'M18 4a3 3 0 0 1 3 3v8a3 3 0 0 1 -3 3h-5l-5 3v-3h-2a3 3 0 0 1 -3 -3v-8a3 3 0 0 1 3 -3h12z',
    },
  ],
  repeat: [
    {t: 'p', d: 'M4 12v-3a3 3 0 0 1 3 -3h13m-3 -3l3 3l-3 3'},
    {t: 'p', d: 'M20 12v3a3 3 0 0 1 -3 3h-13m3 3l-3 -3l3 -3'},
  ],
  bookmark: [
    {t: 'p', d: 'M18 7v14l-6 -4l-6 4v-14a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4z'},
  ],
  sparkles: [
    {
      t: 'p',
      d: 'M16 18a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2zm0 -12a2 2 0 0 1 2 2a2 2 0 0 1 2 -2a2 2 0 0 1 -2 -2a2 2 0 0 1 -2 2zm-7 12a6 6 0 0 1 6 -6a6 6 0 0 1 -6 -6a6 6 0 0 1 -6 6a6 6 0 0 1 6 6z',
    },
  ],
  battery: [
    {
      t: 'p',
      d: 'M6 7h11a2 2 0 0 1 2 2v.5a.5 .5 0 0 0 .5 .5a.5 .5 0 0 1 .5 .5v3a.5 .5 0 0 1 -.5 .5a.5 .5 0 0 0 -.5 .5v.5a2 2 0 0 1 -2 2h-11a2 2 0 0 1 -2 -2v-6a2 2 0 0 1 2 -2',
    },
  ],
  'device-mobile': [
    {
      t: 'p',
      d: 'M6 5a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v14a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2v-14z',
    },
    {t: 'p', d: 'M11 4h2'},
    {t: 'p', d: 'M12 17v.01'},
  ],
  'shield-check': [
    {
      t: 'p',
      d: 'M11.46 20.846a12 12 0 0 1 -7.96 -14.846a12 12 0 0 0 8.5 -3a12 12 0 0 0 8.5 3a12 12 0 0 1 -.09 7.06',
    },
    {t: 'p', d: 'M15 19l2 2l4 -4'},
  ],
  settings: [
    {
      t: 'p',
      d: 'M10.325 4.317c.426 -1.756 2.924 -1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543 -.94 3.31 .826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756 .426 1.756 2.924 0 3.35a1.724 1.724 0 0 0 -1.066 2.573c.94 1.543 -.826 3.31 -2.37 2.37a1.724 1.724 0 0 0 -2.572 1.065c-.426 1.756 -2.924 1.756 -3.35 0a1.724 1.724 0 0 0 -2.573 -1.066c-1.543 .94 -3.31 -.826 -2.37 -2.37a1.724 1.724 0 0 0 -1.065 -2.572c-1.756 -.426 -1.756 -2.924 0 -3.35a1.724 1.724 0 0 0 1.066 -2.573c-.94 -1.543 .826 -3.31 2.37 -2.37c1 .608 2.296 .07 2.572 -1.065z',
    },
    {t: 'p', d: 'M9 12a3 3 0 1 0 6 0a3 3 0 0 0 -6 0'},
  ],
  bolt: [{t: 'p', d: 'M13 3l0 7l6 0l-8 11l0 -7l-6 0l8 -11'}],
  plus: [
    {t: 'p', d: 'M12 5l0 14'},
    {t: 'p', d: 'M5 12l14 0'},
  ],
  x: [
    {t: 'p', d: 'M18 6l-12 12'},
    {t: 'p', d: 'M6 6l12 12'},
  ],
  trash: [
    {t: 'p', d: 'M4 7l16 0'},
    {t: 'p', d: 'M10 11l0 6'},
    {t: 'p', d: 'M14 11l0 6'},
    {t: 'p', d: 'M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12'},
    {t: 'p', d: 'M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3'},
  ],
  download: [
    {t: 'p', d: 'M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2 -2v-2'},
    {t: 'p', d: 'M7 11l5 5l5 -5'},
    {t: 'p', d: 'M12 4l0 12'},
  ],
  'share-3': [
    {
      t: 'p',
      d: 'M13 4v4c-6.575 1.028 -9.02 6.788 -10 12c-.037 .206 5.384 -5.962 10 -6v4l8 -7l-8 -7z',
    },
  ],
  'external-link': [
    {
      t: 'p',
      d: 'M12 6h-6a2 2 0 0 0 -2 2v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2 -2v-6',
    },
    {t: 'p', d: 'M11 13l9 -9'},
    {t: 'p', d: 'M15 4h5v5'},
  ],
  star: [
    {
      t: 'p',
      d: 'M12 17.75l-6.172 3.245l1.179 -6.873l-5 -4.867l6.9 -1l3.086 -6.253l3.086 6.253l6.9 1l-5 4.867l1.179 6.873z',
    },
  ],
  check: [{t: 'p', d: 'M5 12l5 5l10 -10'}],
  phone: [
    {
      t: 'p',
      d: 'M5 4h4l2 5l-2.5 1.5a11 11 0 0 0 5 5l1.5 -2.5l5 2v4a2 2 0 0 1 -2 2a16 16 0 0 1 -15 -15a2 2 0 0 1 2 -2',
    },
  ],
}

export function TablerIcon({
  name,
  size = 24,
  color = 'currentColor',
  strokeWidth = 1.75,
}: {
  name: TablerName
  size?: number
  color?: string
  strokeWidth?: number
}) {
  const shapes = SHAPES[name] ?? []
  const common = {
    stroke: color,
    strokeWidth,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    fill: 'none',
  }

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {shapes.map((s, i) => {
        switch (s.t) {
          case 'p':
            return <Path key={i} d={s.d} {...common} />
          case 'c':
            return <Circle key={i} cx={s.cx} cy={s.cy} r={s.r} {...common} />
          case 'r':
            return (
              <Rect
                key={i}
                x={s.x}
                y={s.y}
                width={s.width}
                height={s.height}
                rx={s.rx}
                {...common}
              />
            )
          case 'l':
            return (
              <Line
                key={i}
                x1={s.x1}
                y1={s.y1}
                x2={s.x2}
                y2={s.y2}
                {...common}
              />
            )
          case 'pl':
            return <Polyline key={i} points={s.points} {...common} />
        }
      })}
    </Svg>
  )
}
