import {useState} from 'react'
import {
  Pressable,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native'

type Props = Omit<PressableProps, 'style'> & {
  style?: StyleProp<ViewStyle>
  hoverStyle?: StyleProp<ViewStyle>
}

/**
 * Pressable يعرف حالة المؤشر فوقه، فتصعد البطاقات قليلًا وتُبرز إطارها على
 * الحاسوب. على اللمس لا يحدث شيء لأن onHoverIn لا يُستدعى.
 */
export function PxPressable({
  style,
  hoverStyle,
  onHoverIn,
  onHoverOut,
  ...rest
}: Props) {
  const [hovered, setHovered] = useState(false)
  return (
    <Pressable
      {...rest}
      onHoverIn={e => {
        setHovered(true)
        onHoverIn?.(e)
      }}
      onHoverOut={e => {
        setHovered(false)
        onHoverOut?.(e)
      }}
      style={({pressed}) => [
        style,
        hovered && hoverStyle,
        pressed && {opacity: 0.85},
      ]}
    />
  )
}
