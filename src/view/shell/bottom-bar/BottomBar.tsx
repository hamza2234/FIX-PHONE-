import {type JSX, useCallback, useEffect} from 'react'
import {type GestureResponderEvent, StyleSheet, View} from 'react-native'
import Animated, {
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated'
import {useSafeAreaInsets} from 'react-native-safe-area-context'
import {Trans, useLingui} from '@lingui/react/macro'
import {type BottomTabBarProps} from '@react-navigation/bottom-tabs'
import {StackActions} from '@react-navigation/native'

import {PressableScale} from '#/lib/custom-animations/PressableScale'
import {useHaptics} from '#/lib/haptics'
import {useDedupe} from '#/lib/hooks/useDedupe'
import {useHideBottomBarBorder} from '#/lib/hooks/useHideBottomBarBorder'
import {useMinimalShellFooterTransform} from '#/lib/hooks/useMinimalShellTransform'
import {useNavigationTabState} from '#/lib/hooks/useNavigationTabState'
import {clamp} from '#/lib/numbers'
import {getTabState, TabState} from '#/lib/routes/helpers'
import {type SharedNavTab, TAB_TO_NAV_ITEM} from '#/lib/routes/tab-to-nav-item'
import {emitSoftReset} from '#/state/events'
import {useHomeBadge} from '#/state/home-badge'
import {useSession} from '#/state/session'
import {useLoggedOutViewControls} from '#/state/shell/logged-out'
import {useShellLayout} from '#/state/shell/shell-layout'
import {useCloseAllActiveElements} from '#/state/util'
import {DotGrid2x3_Stroke2_Corner0_Rounded as SchematicsIcon} from '#/components/icons/DotGrid'
import {
  HomeOpen_Filled_Corner0_Rounded as HomeFilled,
  HomeOpen_Stoke2_Corner0_Rounded as Home,
} from '#/components/icons/HomeOpen'
import {
  Person_Filled_Corner2_Rounded as PersonFilled,
  Person_Stroke2_Corner0_Rounded as Person,
} from '#/components/icons/Person'
import {Phone_Stroke2_Corner0_Rounded as PhoneIcon} from '#/components/icons/Phone'
import {
  Play_Filled_Corner2_Rounded as ReelsFilled,
  Play_Stroke2_Corner2_Rounded as Reels,
} from '#/components/icons/Play'
import {Logo} from '#/view/icons/Logo'
import {Logotype} from '#/view/icons/Logotype'
import {atoms as a, useTheme} from '#/alf'
import {Button, ButtonText} from '#/components/Button'
import {Text} from '#/components/Typography'
import {useDialogControl} from '#/components/Dialog'
import {SwitchAccountDialog} from '#/components/dialogs/SwitchAccount'
import {useAnalytics} from '#/analytics'
import {useAppTheme} from '#/features/phonex/appTheme'
import {type NavKey} from '#/features/phonex/NavIcons'
import {TablerIcon} from '#/features/phonex/TablerIcons'
import {useNavigationLayout} from '#/storage/hooks/ui-preferences'
import {styles} from './BottomBarStyles'

export function BottomBar({navigation}: BottomTabBarProps) {
  const {hasSession} = useSession()
  const t = useTheme()
  const {t: l} = useLingui()
  const ax = useAnalytics()
  const safeAreaInsets = useSafeAreaInsets()
  const {footerHeight} = useShellLayout()
  const {isAtHome, isAtReels, isAtPhoneX, isAtSchematics, isAtMyProfile} =
    useNavigationTabState()
  const hasHomeBadge = useHomeBadge()
  const footerMinimalShellTransform = useMinimalShellFooterTransform()
  const {requestSwitchToAccount} = useLoggedOutViewControls()
  const closeAllActiveElements = useCloseAllActiveElements()
  const dedupe = useDedupe()
  const accountSwitchControl = useDialogControl()
  const haptics = useHaptics()
  const hideBorder = useHideBottomBarBorder()
  const [navigationLayout] = useNavigationLayout()
  const {theme} = useAppTheme()
  const themed = theme.id !== 'default'

  const navigationLayoutStyle =
    navigationLayout === 'windows'
      ? {
          bottom: 8,
          left: 10,
          right: 10,
          borderRadius: 26,
          borderWidth: StyleSheet.hairlineWidth,
          overflow: 'hidden' as const,
        }
      : navigationLayout === 'deck'
        ? {
            borderTopLeftRadius: 20,
            borderTopRightRadius: 20,
            borderTopWidth: StyleSheet.hairlineWidth,
          }
        : navigationLayout === 'tabs'
          ? {paddingLeft: 0, paddingRight: 0}
          : undefined

  const showSignIn = useCallback(() => {
    closeAllActiveElements()
    requestSwitchToAccount({requestedAccount: 'none'})
  }, [requestSwitchToAccount, closeAllActiveElements])

  const showCreateAccount = useCallback(() => {
    closeAllActiveElements()
    requestSwitchToAccount({requestedAccount: 'new'})
    // setShowLoggedOut(true)
  }, [requestSwitchToAccount, closeAllActiveElements])

  const onPressTab = useCallback(
    (tab: SharedNavTab) => {
      ax.metric('nav:click', {
        item: TAB_TO_NAV_ITEM[tab],
        surface: 'bottomBar',
      })
      const state = navigation.getState()
      const tabState = getTabState(state, tab)
      if (tabState === TabState.InsideAtRoot) {
        emitSoftReset()
      } else if (tabState === TabState.Inside) {
        // find the correct navigator in which to pop-to-top
        const target = state.routes.find(route => route.name === `${tab}Tab`)
          ?.state?.key
        dedupe(() => {
          if (target) {
            // if we found it, trigger pop-to-top
            navigation.dispatch({
              ...StackActions.popToTop(),
              target,
            })
          } else {
            // fallback: reset navigation
            navigation.reset({
              index: 0,
              routes: [{name: `${tab}Tab`}],
            })
          }
        })
      } else {
        dedupe(() => navigation.navigate(`${tab}Tab`))
      }
    },
    [navigation, dedupe, ax],
  )
  const onPressHome = useCallback(() => onPressTab('Home'), [onPressTab])
  const onPressReels = useCallback(() => onPressTab('Reels'), [onPressTab])
  const onPressPhoneX = useCallback(() => onPressTab('PhoneX'), [onPressTab])
  const onPressSchematics = useCallback(
    () => onPressTab('Schematics'),
    [onPressTab],
  )
  const onPressProfile = useCallback(() => {
    onPressTab('MyProfile')
  }, [onPressTab])

  const onLongPressProfile = useCallback(() => {
    haptics.longPress()
    accountSwitchControl.open()
  }, [accountSwitchControl, haptics])

  return (
    <>
      <SwitchAccountDialog control={accountSwitchControl} />
      <Animated.View
        style={[
          styles.bottomBar,
          t.atoms.bg,
          hideBorder
            ? {borderColor: t.atoms.bg.backgroundColor}
            : t.atoms.border_contrast_low,
          {paddingBottom: clamp(safeAreaInsets.bottom, 15, 60)},
          themed && {
            borderTopColor: theme.accent + '55',
            borderTopWidth: 1,
            shadowColor: theme.accent,
            shadowOpacity: 0.25,
            shadowRadius: 12,
            shadowOffset: {width: 0, height: -4},
            elevation: 12,
          },
          navigationLayoutStyle,
          footerMinimalShellTransform,
        ]}
        onLayout={e => {
          footerHeight.set(e.nativeEvent.layout.height)
        }}>
        {hasSession ? (
          <>
            <Btn
              testID="bottomBarHomeBtn"
              navKey="home"
              label="الرئيسية"
              icon={Home}
              activeIcon={HomeFilled}
              active={isAtHome}
              hasNew={hasHomeBadge}
              onPress={onPressHome}
              accessibilityRole="tab"
              accessibilityLabel={l`Home`}
              accessibilityHint=""
            />
            <Btn
              testID="bottomBarReelsBtn"
              navKey="reels"
              label="ريلز"
              icon={Reels}
              activeIcon={ReelsFilled}
              active={isAtReels}
              onPress={onPressReels}
              accessibilityRole="tab"
              accessibilityLabel={l`Reels`}
              accessibilityHint=""
            />
            <Btn
              testID="bottomBarPhoneXBtn"
              navKey="compat"
              label="التوافقات"
              icon={PhoneIcon}
              active={isAtPhoneX}
              onPress={onPressPhoneX}
              accessibilityRole="tab"
              accessibilityLabel="التوافقات"
              accessibilityHint=""
            />
            <Btn
              testID="bottomBarSchematicsBtn"
              navKey="schem"
              label="المخططات"
              icon={SchematicsIcon}
              active={isAtSchematics}
              onPress={onPressSchematics}
              accessibilityRole="tab"
              accessibilityLabel="المخططات"
              accessibilityHint=""
            />
            <Btn
              testID="bottomBarProfileBtn"
              navKey="profile"
              label="حسابي"
              icon={Person}
              activeIcon={PersonFilled}
              active={isAtMyProfile}
              onPress={onPressProfile}
              onLongPress={onLongPressProfile}
              accessibilityRole="tab"
              accessibilityLabel={l`Profile`}
              accessibilityHint=""
            />
          </>
        ) : (
          <>
            <View
              style={{
                width: '100%',
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingTop: 14,
                paddingBottom: 2,
                paddingLeft: 14,
                paddingRight: 6,
                gap: 8,
              }}>
              <View
                style={{flexDirection: 'row', alignItems: 'center', gap: 8}}>
                <Logo allowVariants={false} width={28} />
                <View style={{paddingTop: 4}}>
                  <Logotype width={80} fill={t.atoms.text.color} />
                </View>
              </View>

              <View style={[a.flex_row, a.flex_wrap, a.gap_sm]}>
                <Button
                  onPress={showCreateAccount}
                  label={l`Create account`}
                  size="small"
                  color="primary">
                  <ButtonText>
                    <Trans>Create account</Trans>
                  </ButtonText>
                </Button>
                <Button
                  onPress={showSignIn}
                  label={l`Sign in`}
                  size="small"
                  color="secondary">
                  <ButtonText>
                    <Trans>Sign in</Trans>
                  </ButtonText>
                </Button>
              </View>
            </View>
          </>
        )}
      </Animated.View>
    </>
  )
}

interface BtnProps extends Pick<
  React.ComponentProps<typeof PressableScale>,
  | 'accessible'
  | 'accessibilityRole'
  | 'accessibilityHint'
  | 'accessibilityLabel'
> {
  testID?: string
  navKey?: NavKey
  label: string
  icon?: React.ComponentType<{fill?: string; width?: number; height?: number}>
  activeIcon?: React.ComponentType<{
    fill?: string
    width?: number
    height?: number
  }>
  active?: boolean
  hasNew?: boolean
  onPress?: (event: GestureResponderEvent) => void
  onLongPress?: (event: GestureResponderEvent) => void
}

const TABLER_NAV = {
  home: 'home-2',
  reels: 'player-play',
  compat: 'tool',
  schem: 'cpu',
  profile: 'user',
} as const

function Btn({
  testID,
  navKey,
  label,
  icon: Icon,
  activeIcon: ActiveIcon,
  active,
  hasNew,
  onPress,
  onLongPress,
  accessible,
  accessibilityHint,
  accessibilityLabel,
}: BtnProps) {
  const t = useTheme()
  const {theme} = useAppTheme()
  const themed = theme.id !== 'default' && !!navKey
  const accent = themed ? theme.accent : t.palette.primary_500

  const progress = useSharedValue(active ? 1 : 0)
  useEffect(() => {
    progress.value = withSpring(active ? 1 : 0, {
      damping: 15,
      stiffness: 180,
      mass: 0.6,
    })
  }, [active, progress])
  const pillStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{scale: 0.55 + 0.45 * progress.value}],
  }))

  return (
    <PressableScale
      testID={testID}
      style={[styles.ctrl, a.flex_1]}
      onPress={onPress}
      onLongPress={onLongPress}
      accessible={accessible}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      targetScale={0.9}
      accessibilityLargeContentTitle={accessibilityLabel}
      accessibilityShowsLargeContentViewer>
      {themed ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.pill,
            {backgroundColor: theme.accent + '1F'},
            pillStyle,
          ]}
        />
      ) : null}
      {themed ? (
        <View style={styles.tabIcon}>
          <TablerIcon
            name={TABLER_NAV[navKey!]}
            color={active ? accent : t.atoms.text.color}
            size={23}
            strokeWidth={active ? 2.1 : 1.8}
          />
        </View>
      ) : Icon ? (
        <View style={styles.tabIcon}>
          {(() => {
            const Glyph = active && ActiveIcon ? ActiveIcon : Icon
            return (
              <Glyph
                fill={active ? t.palette.primary_500 : t.atoms.text.color}
                width={22}
                height={22}
              />
            )
          })()}
        </View>
      ) : null}
      <Text
        numberOfLines={1}
        style={[
          styles.tabLabel,
          {
            color: active ? accent : t.atoms.text.color,
            fontWeight: active ? '800' : '600',
          },
        ]}>
        {label}
      </Text>
      {hasNew ? (
        <View style={[styles.hasNewBadge, {backgroundColor: accent}]} />
      ) : null}
    </PressableScale>
  )
}
