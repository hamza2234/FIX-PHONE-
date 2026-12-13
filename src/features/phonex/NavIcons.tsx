import Svg, {Path, Rect} from 'react-native-svg'

export type NavKey = 'home' | 'reels' | 'compat' | 'schem' | 'profile'

const PATHS: Record<NavKey, string> = {
  home: 'M4 10.6 12 4l8 6.6V19a2 2 0 0 1-2 2h-3.2v-5.4H9.2V21H6a2 2 0 0 1-2-2z',
  reels: 'M9.8 8.6v6.8l5.6-3.4z',
  compat:
    'M12 7.6 13.1 10.9 16.4 12 13.1 13.1 12 16.4 10.9 13.1 7.6 12 10.9 10.9z',
  schem:
    'M8.4 8.4h7.2v7.2H8.4zM9.8 4.2v4.2M14.2 4.2v4.2M9.8 15.6v4.2M14.2 15.6v4.2M4.2 9.8h4.2M4.2 14.2h4.2M15.6 9.8h4.2M15.6 14.2h4.2',
  profile: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.8 20.4a7.4 7.4 0 0 1 14.4 0',
}

/**
 * أيقونات شريط التنقل الخاصة بالثيمات. «تكنو» خطوط رفيعة حادة،
 * و«فخم» نفس الخطوط لكن مملوءة بلمسة ذهبية.
 */
export function ThemeNavIcon({
  name,
  color,
  filled,
  size = 22,
  strokeWidth = 1.9,
}: {
  name: NavKey
  color: string
  filled?: boolean
  size?: number
  strokeWidth?: number
}) {
  const d = PATHS[name]
  const isReels = name === 'reels'

  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      {isReels ? (
        <Rect
          x={3.2}
          y={3.2}
          width={17.6}
          height={17.6}
          rx={5.4}
          stroke={color}
          strokeWidth={strokeWidth}
          fill={filled ? color + '22' : 'none'}
        />
      ) : null}
      <Path
        d={d}
        stroke={color}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill={filled ? color + '33' : 'none'}
      />
    </Svg>
  )
}
