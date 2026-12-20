# AGENTS.md – Bluesky Social App Development Guide

This document provides guidance for working effectively in the Bluesky Social app codebase.

## Project Overview

Bluesky Social is a cross-platform social media application built with React Native and Expo. It runs on iOS, Android, and Web, connecting to the AT Protocol (atproto) decentralized social network.

**Tech Stack:**

- React 19.3
- React Native 0.88 with Expo 58
- TypeScript 7
- React Navigation 7 for routing
- TanStack Query (React Query) for data fetching
- Lingui 5 for internationalization
- Custom design system called ALF (Application Layout Framework)

Prefer using the latest features available for each of these libraries (exact versions are found in `package.json`). For example, prefer `@lingui/react/macro` over `@lingui/react`. Suggest refactoring legacy or deprecated uses.

## Essential Commands

```bash
# Development
pnpm start              # Start Expo dev server
pnpm web                # Start web version
pnpm android            # Run on Android
pnpm ios                # Run on iOS

# Testing & Quality
# IMPORTANT: Always use these pnpm scripts, never call the underlying tools directly
pnpm test               # Run Jest tests
pnpm lint               # Run Oxlint
pnpm typecheck          # Run TypeScript type checking
pnpm prettier           # Run Prettier for code formatting

# Internationalization
# DO NOT run these commands - extraction and compilation are handled by CI
pnpm intl:extract       # Extract translation strings (nightly CI job)
pnpm intl:compile       # Compile translations for runtime (nightly CI job)

# Build
pnpm build-web          # Build web version
pnpm prebuild           # Generate native projects
```

## Project Structure

```
src/
├── alf/                    # Design system (ALF) - themes, atoms, tokens
├── components/             # Shared UI components (Button, Dialog, Menu, etc.)
├── screens/                # Full-page screen components (newer pattern)
├── features/               # Macro-features that bridge components/screens
├── view/
│   ├── screens/            # Full-page screens (legacy location)
│   ├── com/                # Reusable view components
│   └── shell/              # App shell (navigation bars, tabs)
├── state/
│   ├── queries/            # TanStack Query hooks
│   ├── preferences/        # User preferences (React Context)
│   ├── session/            # Authentication state
│   └── persisted/          # Persistent storage layer
├── lib/                    # Utilities, constants, helpers
├── locale/                 # i18n configuration and language files
└── Navigation.tsx          # Main navigation configuration
```

### Project Structure in Depth

When building new things, follow these guidelines for where to put code.

#### Components vs Screens vs Features

**Components** are reusable UI elements that are not full screens. Should be
platform-agnostic when possible. Examples: Button, Dialog, Menu, TextField. Put
these in `/components` if they are shared across screens.

**Screens** are full-page components that represent a route in the app. They
often contain multiple components and handle layout for a page. New screens
should go in `/screens` (not `/view/screens`) to encourage better organization
and separation from legacy code.

For complex screens that have specific components or data needs that _are not
shared by other screens_, we encourage subdirectories within `/screens/<name>`
e.g. `/screens/ProfileScreen/ProfileScreen.tsx` and
`/screens/ProfileScreen/components/`.

**Features** are higher-level modules that may include context, data fetching,
components, and utilities related to a specific feature e.g.
`/features/liveNow`. They don't neatly fit into components or screens and often
span multiple screens. This is an optional pattern for organizing complex
features.

#### Legacy Directories

For the most part, avoid writing new files into the `/view` directory and
subdirectories. This is the older pattern for organizing screens and components,
and it has become a bit disorganized over time. New development should go into
`/screens`, `/components`, and `/features`.

#### State

The `/state` directory is where we've historically put all our data fetching and
state management logic. This is perfectly fine, but for new features, consider
organizing state logic closer to the components that use it, either within a
feature directory or co-located with a screen. The key is to keep related code
together and avoid having "god files" with too much unrelated logic.

#### Lib

The `/lib` directory is for utilities and helpers that don't fit into other
categories. This can include things like API clients, formatting functions,
constants, and other shared logic.

#### Top Level Directories

Avoid writing new top-level subdirectories within `/src`. We've done this for a
few things in the past that, but we have stronger patterns now. Examples:
`/logger` should probably have been written into `/lib`. And `ageAssurance` is
better classified within `/features`. We will probably migrate these things
eventually.

### File and Directory Naming Conventions

Typically JS style for variables, functions, etc. We use ProudCamelCase for
components, and camelCase directories and files.

For "macro" cases in `/features`, `/screens`, or `/components`, co-locate related
code in a directory with an `index.tsx` main component plus sibling
components/hooks/utils (e.g. `screens/ProfileScreen/index.tsx` +
`screens/ProfileScreen/components/`). Keep related code together so it lives where
someone would look for it. Don't overdo it: a component that fits in one file
should just be `Component.tsx`, not `Component/index.tsx`.

Platform-specific files are covered under "Platform-Specific Code" below.

### Comments

Comment code when necessary to explain the “why” behind something; avoid
comments that simply describe the code. Avoid Unicode characters in comments,
e.g., use `-` not `—`.

Always use docblock (`/** */`) syntax for comments that document a type, type
member, method, function, or variable. These are the comments a reader expects
to find attached to a named declaration, and the docblock form makes that intent
clear and surfaces nicely in editor tooltips.

```tsx
type DateFieldProps = {
  /**
   * An empty string renders the placeholder and opens the picker at today (or
   * maximumDate, if earlier).
   */
  value: string | Date
}

/**
 * Date-only input. Accepts a string in the format YYYY-MM-DD, or a Date object.
 */
export function DateField() {}
```

More generally, any multiline comment should use the `/* */` block syntax rather
than stacked `//` lines. Reserve `//` for short, single-line comments.

```tsx
/*
 * The picker requires a valid date, so when value is empty we fall back to
 * maximumDate (if set) or today.
 */
const fallbackDate = maximumDate ? toSimpleDateString(maximumDate) : today
```

### Documentation and Tests Within Features

For larger features or components, co-locate documentation and tests with the
code. A `README.md` in the directory (the `/Component/index.tsx` pattern lends
itself well to this) can document the whole feature, and feature-specific tests
belong alongside it as `Component.test.tsx` or in a `__tests__/` subdirectory.
Both are optional.

## Styling System (ALF)

ALF is the custom design system. Tailwind-inspired naming with underscores
instead of hyphens. Static atoms (`atoms as a`) are theme-independent; theme
atoms/palette come from `useTheme()` (`t.atoms.bg`, `t.palette.primary_500`).
Style props take an array of atoms + theme atoms + raw styles.

Order atoms by: flexbox (`a.flex_row`), spacing (`a.px_md`), text (`a.font_bold`),
themes (`t.atoms.text`), then raw styles (`{backgroundColor: t.palette.primary_500}`).

```tsx
import {atoms as a, useTheme} from '#/alf'

const t = useTheme()
<View style={[a.flex_row, a.gap_md, a.p_lg, t.atoms.bg]} />
```

### Key Concepts

Static atoms live in `a.*` (e.g. `a.flex_row`, `a.p_md`, `a.rounded_md`,
`a.text_lg`). Theme atoms/palette come from `useTheme()` (`t.atoms.bg`,
`t.atoms.text`, `t.atoms.border_contrast_low`, `t.palette.primary_500`).

**Platform utilities** (`import {web, native, ios, android, platform} from '#/alf'`)
return conditional styles inline in a style array: `web({cursor: 'pointer'})`,
`native({paddingBottom: 20})`, `platform({ios: {...}, android: {...}, web: {...}})`.

**Breakpoints:** `const {gtPhone, gtMobile, gtTablet} = useBreakpoints()` from `#/alf`.

### Naming Conventions

- Spacing: `2xs`, `xs`, `sm`, `md`, `lg`, `xl`, `2xl` (t-shirt sizes)
- Text: `text_xs`, `text_sm`, `text_md`, `text_lg`, `text_xl`
- Gaps/Padding: `gap_sm`, `p_md`, `px_lg`, `py_xl`
- Flex: `flex_row`, `flex_1`, `align_center`, `justify_between`
- Borders: `border`, `border_t`, `rounded_md`, `rounded_full`

## Component Patterns

- Prefer fragment shorthand over `Fragment` unless a `key` is needed.
- Prefer functions over arrow functions for component declarations.
- Prefer prop destructuring via parameters over a const within the component.
- Prefer inline types over `Props` types or interfaces.
- Set reasonable defaults for optional props.
- Prefer the implicit global `React` for types over `type` imports.

```tsx
import {Fragment} from 'react'
import {View} from 'react-native'
import {Trans} from '@lingui/react/macro'

import {Text} from '#/components/Typography'

function MyComponent({
  items = [],
  children,
}: {
  items?: string[]
  children: React.ReactNode
}) {
  return (
    <>
      <View>
        <Text>
          <Trans>Example</Trans>
        </Text>
      </View>
      <View>
        {items.map((item, index) => (
          <Fragment key={item}>
            <Text>{index}</Text>
            <Text>{item}</Text>
          </Fragment>
        ))}
        {children}
      </View>
    </>
  )
}
```

### Dialog Component

Lives in `#/components/Dialog`. Bottom sheet on native, modal on web. Manage
state with `useDialogControl()`. `Dialog.Handle` renders native-only, `Dialog.Close`
web-only. CRITICAL: run any post-close action inside the `control.close(() => ...)`
callback (see Footguns). Compound-component usage; canonical example in any dialog
under `#/components`.

### Menu Component

Lives in `#/components/Menu`. Dropdown on web, bottom sheet dialog on native.
`Menu.Divider` is web-only, `Menu.ContainerItem` native-only. Compound API
(`Menu.Root` / `Menu.Trigger` / `Menu.Outer` / `Menu.Group` / `Menu.Item`); grep
existing usages across the app for a canonical example.

### Button Component

`import {Button, ButtonText, ButtonIcon} from '#/components/Button'`. Props:

- `color`: `'primary'` | `'secondary'` | `'negative'` | `'primary_subtle'` | `'negative_subtle'` | `'secondary_inverted'`
- `size`: `'tiny'` | `'small'` | `'large'`
- `shape`: `'default'` (pill) | `'round'` | `'square'` | `'rectangular'`
- `variant`: `'solid'` | `'outline'` | `'ghost'` (deprecated, prefer `color`)

### TextField

Compound component at `#/components/forms/TextField` (`TextField.LabelText`,
`TextField.Root`, `TextField.Icon`, `TextField.Input`). Controlled inputs
(`value` + `onChangeText`) are fine and are usually what you want - the old
advice to reach for `defaultValue` was a New Architecture migration concern and
no longer applies. Reach for `defaultValue` only when nothing outside the input
needs to read the text.

### Typography

`import {Text, H1, H2, P} from '#/components/Typography'`. The `Text` default style
is `[a.text_sm, a.leading_snug, t.atoms.text]`. Pass the `emoji` prop to any `Text`
that may contain emoji - user-generated text (display names etc.) almost always
does, so only omit it for static, emoji-free strings: `<Text emoji>Hello!</Text>`.

### Haptics

`const haptics = useHaptics()` from `#/lib/haptics`. Call the method that
describes what happened, not how strong it should feel. Each method maps to the
matching haptic on each platform: iOS feedback generators, and Android
`performHapticFeedback` constants with fallbacks for older API levels. Haptics
do nothing on web or when the user has disabled them.

- `tap()` - light acknowledgement of a tap (like, reply, opening a card)
- `confirm()` - the user committed a change (follow, pin, send a message)
- `longPress()` - a long-press did something (opened a menu or share sheet)
- `toggle(on)` - a switch, checkbox or radio changed; pass the new value
- `selection()` - the highlighted option changed (segmented control, drag slot)
- `threshold()` - a gesture crossed its activation point (swipe-to-reply)
- `dragStart()` - an item was picked up to be dragged
- `success()` / `error()` - something the user was waiting on finished

Only reach for `haptics.platform({ios, android})` when no intent fits, and never
import `expo-haptics` directly. In worklets, destructure the method you need
(`const {threshold} = useHaptics()`) and pass it to `scheduleOnRN`; don't
capture the whole object. The emulator/simulator can't play haptics, so test on
a physical device via the haptics section of the Storybook.

## Internationalization (i18n)

All user-facing strings must be wrapped for translation using Lingui. Include `comment` and/or `context` props when necessary to avoid ambiguity, e.g., “Post” as a noun vs a verb.

Do not mark debug-only strings as translatable. This includes anything only
developers or internal testers see: debug menus, dev-only screens, logs, and all
strings in Storybook (`src/view/screens/Storybook`). Use plain string literals
there.

Prefer using `t` via `import {useLingui} '@lingui/react/macro'` vs `_` via `import {useLingui} from '@lingui/react'`. Alias `t` to `l` to avoid collisions with `const t = useTheme()`. Refactor existing uses of ``_(msg`foo`)`` to use `` l`foo` ``.

Prefer Unicode punctuation over keyboard punctuation, e.g., `“quote”` over `"quote"`. Prefer en dashes preceded by a non-breaking space over em dashes, e.g., `one – two` over `one—two`.

```tsx
import {plural} from '@lingui/core/macro'
import {Trans, useLingui} from '@lingui/react/macro'

function MyComponent() {
  const {t: l} = useLingui()

  // Simple strings - use the l macro
  const title = l`Settings`
  const errorMessage = l({
    message: 'Something went wrong',
    comment: 'Generic error message for unknown/unhandled errors.',
    context: 'Toast',
  })

  // Strings with variables
  const greeting = l`Hello, ${name}!`

  // Pluralization
  const countLabel = plural(count, {
    one: '# item',
    other: '# items',
  })

  // JSX content - use Trans component
  return (
    <Text>
      <Trans>
        Welcome to <Text style={a.font_bold}>Bluesky</Text>, {name}!
      </Trans>
    </Text>
  )
}
```

Prefer `i18n.date` for date and time formatting. This ensures formatting is re-applied when the language changes at runtime. Refactor existing uses of `Intl.DateTimeFormat` to use `i18n.date`.

```tsx
import {useLingui} from '@lingui/react/macro'

function MyComponent() {
  const {i18n} = useLingui()

  const createdAt = new Date()

  return i18n.date(createdAt, {
    dateStyle: 'medium',
    timeStyle: 'medium',
  })
}
```

**Commands:**

```bash
# DO NOT run these commands - extraction and compilation are handled by a nightly CI job
pnpm intl:extract    # Extract new strings to locale files
pnpm intl:compile    # Compile translations for runtime
```

## State Management

### TanStack Query (Data Fetching)

Follow the established pattern in `src/state/queries/`; `src/state/queries/feed.ts`
is a good canonical reference (it uses `createQueryKey`, matching key roots,
`useInfiniteQuery`, and `persistedVersion`).

- Build query keys with `createQueryKey(root, args)` (from `#/state/queries/util`)
  using an object for `args`. The key root variable should match the hook name.
- Naming conventions: `use[Name]Query` for queries, `use[Name]Mutation` for
  mutations, `use[Name]CacheMutation` for helpers that mutate cached data directly.
- Stale times come from `STALE` in `src/state/queries/index.ts`: `STALE.SECONDS.FIFTEEN`,
  `STALE.MINUTES.ONE`, `STALE.MINUTES.FIVE`, `STALE.HOURS.ONE`, `STALE.INFINITY`.
- Paginated atproto APIs (those returning a `cursor`) use `useInfiniteQuery` with
  `getNextPageParam: page => page.cursor`; flatten results with
  `data?.pages.flatMap(page => page.items) ?? []`.
- Persist a query across restarts by passing options:
  `createQueryKey(root, args, {persistedVersion: n})`. Bumping `n` clears the old
  persisted data and refetches - do this whenever the data shape changes.
- Error handling in mutations: don't log network errors (just inform the user),
  handle typed XRPC errors specifically (e.g. `err instanceof SomeNsid.SomeError`),
  and send unexpected errors to `logger.error('...', {safeMessage: error})`.

### Preferences (React Context)

Boolean/simple UI preferences are exposed as paired hooks from `#/state/preferences`,
e.g. `useAutoplayDisabled()` / `useSetAutoplayDisabled()`.

### Session State

`import {useSession, useAgent} from '#/state/session'`. `useSession()` gives
`hasSession` and `currentAccount`; `useAgent()` gives the atproto agent for API calls.

## Navigation

React Navigation with type-safe route params. Type a screen with
`NativeStackScreenProps<CommonNavigatorParams, 'X'>` (`route`/`navigation` come
from props; params via `route.params`). Navigate programmatically with
`useNavigation()`, or the `navigate` helper from `#/Navigation`. Config lives in
`src/Navigation.tsx`, routes in `src/routes.ts`, types in `src/lib/routes/types.ts`.

## Platform-Specific Code

Use file extensions for platform-specific implementations. The bundler resolves
them automatically - just import the base path normally, never a conditional
`require()`.

```
Component.tsx          # Shared/default
Component.web.tsx      # Web-only
Component.native.tsx   # iOS + Android
Component.ios.tsx      # iOS-only
Component.android.tsx  # Android-only
```

Prefer grouping variants into a `Component/` directory (`index.tsx`,
`index.web.tsx`, `index.native.tsx`) rather than sibling `Component.web.tsx` files,
so the shared surface reads as one "macro" module (e.g. `src/components/Dialog/index.tsx`
native vs `index.web.tsx` web). The app has both patterns; the directory form is
preferred for new code.

```tsx
// CORRECT - bundler picks storage.ts or storage.web.ts automatically
import * as storage from '#/state/drafts/storage'

// WRONG - don't use require() or conditional imports for platform files
const storage = IS_NATIVE
  ? require('#/state/drafts/storage')
  : require('#/state/drafts/storage.web')
```

Runtime platform detection (not for imports): `import {IS_WEB, IS_NATIVE, IS_IOS, IS_ANDROID} from '#/env'`.

## Import Aliases

Always use the `#/` alias for absolute imports:

```tsx
// Good
import {useSession} from '#/state/session'
import {atoms as a, useTheme} from '#/alf'
import {Button} from '#/components/Button'

// Avoid
import {useSession} from '../../../state/session'
```

## Footguns

Common pitfalls to avoid in this codebase:

### Dialog Close Callback (Critical)

**Always use `control.close(() => ...)` when performing actions after closing a dialog.** The callback ensures the action runs after the dialog's close animation completes. Failing to do this causes race conditions with React state updates.

```tsx
// WRONG - causes bugs with state updates, navigation, opening other dialogs
const onConfirm = () => {
  control.close()
  navigation.navigate('Home') // May race with dialog animation
}

// WRONG - same problem
const onConfirm = () => {
  control.close()
  otherDialogControl.open() // Will likely fail or cause visual glitches
}

// CORRECT - action runs after dialog fully closes
const onConfirm = () => {
  control.close(() => {
    navigation.navigate('Home')
  })
}

// CORRECT - opening another dialog after close
const onConfirm = () => {
  control.close(() => {
    otherDialogControl.open()
  })
}

// CORRECT - state updates after close
const onConfirm = () => {
  control.close(() => {
    setSomeState(newValue)
    onCallback?.()
  })
}
```

This applies to:

- Navigation (`navigation.navigate()`, `navigation.push()`)
- Opening other dialogs or menus
- State updates that affect UI (`setState`, `queryClient.invalidateQueries`)
- Callbacks passed from parent components

The Menu component on iOS specifically uses this pattern – see `src/components/Menu/index.tsx:151`.

### Platform-Specific Behavior

Some components behave differently across platforms:

- `Dialog.Handle` – Only renders on native (drag handle for bottom sheet)
- `Dialog.Close` – Only renders on web (X button)
- `Menu.Divider` – Only renders on web
- `Menu.ContainerItem` – Only works on native

Always test on multiple platforms when using these components.

### React Compiler is Enabled

This codebase uses React Compiler, so **don't proactively add `useMemo` or `useCallback`**. The compiler handles memoization automatically.

```tsx
// UNNECESSARY - React Compiler handles this
const handlePress = useCallback(() => {
  doSomething()
}, [doSomething])

// JUST WRITE THIS
const handlePress = () => {
  doSomething()
}
```

Only use `useMemo`/`useCallback` when you have a specific reason, such as:

- The value is immediately used in an effect's dependency array
- You're passing a callback to a non-React library that needs referential stability

### Patching react-native

`patches/react-native@<version>.patch` is generated - don't edit it or use
`pnpm patch react-native` directly. Each change lives in `patches/react-native/`
as its own patch against pristine react-native, with a `.patch.md` explaining
it. After adding or changing one, run `pnpm patch:react-native` to rebuild the
combined patch. See `patches/react-native/README.md`.

## Best Practices

1. **Accessibility**: Always provide `label` prop for interactive elements, use `accessibilityHint` where helpful

2. **Translations**: Wrap ALL user-facing strings with the `` l`…` `` macro or the `<Trans>` component

3. **Styling**: Combine static atoms with theme atoms, use platform utilities for platform-specific styles

4. **State**: Use TanStack Query for server state, React Context for UI preferences

5. **Components**: Check if a component exists in `#/components/` before creating new ones

6. **Types**: Define explicit types for props, use `NativeStackScreenProps` for screens

7. **Testing**: Components should have `testID` props for E2E testing

## Key Files Reference

| Purpose           | Location                                     |
| ----------------- | -------------------------------------------- |
| Theme definitions | `src/alf/themes.ts`                          |
| Design tokens     | `src/alf/tokens.ts`                          |
| Static atoms      | `src/alf/atoms.ts` (extends `@bsky.app/alf`) |
| Navigation config | `src/Navigation.tsx`                         |
| Route definitions | `src/routes.ts`                              |
| Route types       | `src/lib/routes/types.ts`                    |
| Query hooks       | `src/state/queries/*.ts`                     |
| Session state     | `src/state/session/index.tsx`                |
| i18n setup        | `src/locale/i18n.ts`                         |

## Live dev reload

To reload connected Expo dev clients without restarting Metro:

```js
const WebSocket = require('ws')
const ws = new WebSocket('ws://localhost:12000/message')
ws.on('open', () => ws.send(JSON.stringify({version: 2, method: 'reload'})))
```

The message socket requires protocol `version: 2`. Do not send an `Origin` header unless it matches the dev server host, or the trust check will reject the connection.

## PhoneX fork (branch `phonex-isolated`)

Fork of Bluesky at `hamza2234/Bluesky`, plus a standalone backend in `story-api/`
(Cloudflare Worker + D1 + R2 + KV) that serves subscriptions, compatibility
data, schematics and the APK download.

Key places:

- `src/screens/PhoneX/` – `PhoneXScreen` (compat/schem tabs), `CompatScreen`,
  `SchematicsScreen`, `OwnerPanel`.
- `src/features/phonex/` – API client, i18n, theme, `SupportFab`.
- `src/view/screens/Home.tsx` – home pager; deliberately only two tabs
  (هواتف, اكتشاف). Compat and schematics are reached from the bottom bar.
- `src/lib/api/feed/phone.ts` – phone feed; replies are filtered out so comments
  never surface as standalone posts.

Release pipeline (no EAS account needed):

1. Bump `versionCode` in `app.config.js`.
2. `git push origin phonex-isolated`.
3. `GH_TOKEN=$GITHUB_TOKEN gh workflow run build-phonex-apk.yml --ref phonex-isolated`
   (~30 min; publishes a GitHub Release `phonex-apk-<run_number>`).
4. `gh run download <id> -n PhoneX-APK`, then
   `npx wrangler r2 object put "s-finder/download/PhoneX.apk" --file=PhoneX.apk --content-type=application/vnd.android.package-archive --remote`
   so the link `https://story-api.hmzzhproxy29127.workers.dev/download/PhoneX.apk` serves it.

Never upload to Google Play without explicit approval. Never modify
`/workspace/phonex-original`.

### Play release (AAB) — verified Dec 2026

1. Raise the `versionCode` fallback in `app.config.js` (it is the AAB's only
   source of truth; `build-phonex-aab.yml` sets no `PHONEX_VERSION_CODE`).
   Production was at 67, then 1059 after this release — always read the live
   value first:
   `python3 -c "import sys;sys.path.insert(0,'tools/play');import play_upload as p;sa=p.load_sa('/tmp/play-sa.json');t=p.access_token(sa);e=p.api(t,'POST','/applications/com.xapphamza.phonex/edits',body={});print(p.api(t,'GET',f\"/applications/com.xapphamza.phonex/edits/{e['id']}/tracks\"));p.api(t,'DELETE',f\"/applications/com.xapphamza.phonex/edits/{e['id']}\")"`
2. `gh workflow run build-phonex-aab.yml --ref phonex-isolated`, then
   `gh run download <id> -n PhoneX-AAB-unsigned`.
3. The artifact is **debug-signed**: drop `META-INF/ANDROIDD.SF`,
   `META-INF/ANDROIDD.RSA` and `META-INF/MANIFEST.MF`, repack, then
   `jarsigner -keystore /workspace/keys/upload.jks -storepass … -keypass …    -sigalg SHA256withRSA -digestalg SHA-256 signed.aab upload`
   (alias `upload`, passphrase `PhoneX-Upload-2026`). The signer must be
   SHA1 `70:E3:94:17:60:69:8B:54:CF:3D:1F:8C:62:82:09:C3:09:61:CF:F8`
   (SHA-256 `44:DB:68:4D:29:BC:6A:AE:16:C7:A0:D0:D2:3B:84:9B:89:E4:73:BA:78:4D:83:17:7E:60:46:CA:4F:AD:70:7B`).
   `keystore/PhoneX-keep.zip.enc` holds `PhoneX-keep/upload.jks` and opens with
   **200000 PBKDF2 iterations** — the iteration count is the part that is easy
   to get wrong, plain `-pbkdf2` (10000) fails with "bad decrypt":
   `openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in keystore/PhoneX-keep.zip.enc -out /tmp/keep.zip -pass pass:PhoneX-Upload-2026`
4. `X_PLAY_SA_JSON=/tmp/play-sa.json python3 tools/play/play_upload.py    --aab signed.aab --track production --status completed --notes "…"`
   (`--dry-run` only authenticates).

## story-api contract facts (verified in `story-api/src/index.ts`)

- `GET /v1/compat?q=&brand=&type=&bulk=1&limit=&offset=` — returns `limit` rows
  from `offset` (default 100, max 2000 with `bulk=1`), echoes `limit`/`offset`
  and `total`. Without `bulk`, models are capped at 12 per row; with it, 40.
  A server that does not echo `limit` is pre-Dec-2026: it ignores
  `limit`/`offset` and caps at 100 rows — `prefetchCompat` detects that and the
  screen falls back to per-keystroke server search.
- `bulk=1` counts as **one** `compat_searches` unit per (did, brand, type) per
  hour (KV key `compatbulk:*`, TTL 1h); non-bulk calls count every time.
  Rate limits: 20/min per DID (60 for bulk), 40/min per IP (120 for bulk).
- The compat screen never renders rows before the user types: the downloaded
  pool is search material, not a list. `src/features/phonex/compat-cache.ts`
  keeps it in AsyncStorage (`phonex_compat_v1_<did>:<brand>:<type>`, TTL 7 days)
  and `clearCompatCache()` wipes it when the subscription is inactive or the
  user logs out.
- Worker deploys: `.github/workflows/deploy-story-api.yml` runs
  `wrangler deploy` on pushes touching `story-api/**` when the repo secret
  `CLOUDFLARE_API_TOKEN` exists (it skips with a notice otherwise).
- `GET /v1/schematics` requires `q` (≥2) or `brand`; `limit` ≤ 1000 + `offset`.
  Use `listAllSchematics` (paginates) so no brand is truncated.
- Brand identity colour is `#FF7A18` (`BRAND_ORANGE` in `src/view/icons/Logo.tsx`),
  matching the original Flutter app's `accent`. Default theme is dark
  (`colorMode: 'dark'`, `darkTheme: 'dark'` in `state/persisted/schema.ts`).

## Announcements (owner-managed ads)

- Table `story_announcements (id, json, created_at)`; JSON holds
  `{id,title,subtitle,linkUrl,imageUrl,active,order,createdAt}`.
- `GET /v1/public/announcements` — no auth, returns active ads newest-first.
- `GET|POST /v1/owner/announcements`, `DELETE /v1/owner/announcements/:id` —
  owner only. POST accepts `imageB64` + `imageExt` (png/jpeg/webp/gif, ≤2 MB);
  the worker stores it in R2 under `ads/<id>.<ext>` and returns
  `imageUrl: /v1/ads/<id>.<ext>`, served by `GET /v1/ads/<name>`.
- Owner auth: `x-owner-key` compared in constant time (`safeEqual`), 5 wrong
  guesses per IP per minute → 429. Verified owner DIDs in `story_settings`
  also pass.
- App: `src/features/phonex/AnnouncementsBanner.tsx` (carousel + AsyncStorage
  cache, `refreshAnnouncements()` on pull-to-refresh) is rendered by
  `CompatScreen`; the owner UI lives in the `الإعلانات` tab of `OwnerPanel`.

## Gotchas

- `wrangler r2 object put|get` writes/reads **local miniflare storage** unless
  you pass `--remote`. To upload for real either add `--remote` or use the REST
  API (`PUT /accounts/:id/r2/buckets/:bucket/objects/:key`).
- `wrangler d1 execute --remote` is required for production data.
- Husky pre-commit calls `pnpm` (absent here) → commit with `--no-verify`
  after running `npx oxlint` and `npx jest __tests__/lib` manually.
- Jest cannot import `#/state/preferences/feed-tuners` (RN/worklets). Pure rules
  live in `feedTunerRules.ts` so they stay unit-testable.

## Schematics viewer & phonex feeds (Dec 2026)

- `src/features/phonex/viewer-html.ts` is one HTML string with **two** script
  blocks; `window.__engine` lives in the first, PDF state (`pages`,
  `renderTile`) in the second. Test hooks: `__engine.setScale`, `__tile.*`.
- Images render as a plain `<img>` at natural size (1 image px = 1 CSS px) — do
  not go back to a canvas copy, that was the source of the blurry zoom.
- PDF: base canvas at fit resolution (`MAXSIDE=3072`), then a device-resolution
  **tile** of the visible area on zoom end (`renderTile`, capped 3072 px side).
  Pages >2500 px away are freed (`canvas.width=1`) and re-render on return.
- `src/features/phonex/maintenance.ts` is the only feed source for
  `phonex|foryou` and `phonex|reels`: `searchPosts` with `sort:latest` over
  Arabic maintenance words, filtered by Arabic+keyword, buffered in memory and
  rotated per pull (`nextTurn`). Bluesky's discover/whats-hot caches for minutes
  — that is why the old feeds looked frozen.
- Reels prefetch on Home (`PrefetchReels`) so the screen never shows the
  "no videos" text while loading.

## PhoneX feed pipeline (current, Dec 2026)

- `src/features/phonex/app-feed.ts` owns both stages. `getPool(client, viewerDid,
  {withNetwork})`: `app` = posts carrying the hidden tag `#هاتف` (sources:
  `searchPostsV2` with `hashtags: ['هاتف']`, worker `/v1/community/feed`, own
  posts, `PHONEX_USER_DIDS`), `network` = repair/maintenance tags only.
- `phonex|foryou` passes `withNetwork: false`: **no non-app posts at all**.
  `phonex|reels` keeps both stages, app reels first, then maintenance reels.
- Refresh contract: newest post first if something was published, otherwise the
  order rotates so a pull always changes something.
- Verifying the pipeline for real: jest's RN preset cannot reach the network, so
  bundle a runner with esbuild (`#/` alias plugin + stub for `react-native` /
  `expo-*`) and run it with node — that exercises the real `@atproto/lex` client.
- APK installs: `versionCode` comes from `app.config.js` (`expo prebuild`
  rewrites `android/`, which is untracked). Android refuses to install a lower
  `versionCode` over the installed app, so CI sets `PHONEX_VERSION_CODE` from
  `github.run_number`; keep it increasing or the user silently stays on the old
  build.

## Web/desktop target (started 2026-12-14)

Preview is built with `npx expo export --platform web` (needs `dist/static/`
mirroring `dist/_expo` + `dist/assets`, because the bundle requests
`/static/...`) and served by any static server with SPA fallback; the live
preview runs on port 12000 (`work-1` host). `pnpm` is absent in the sandbox —
call `npx expo` directly.

Responsive contract: `src/features/phonex/layout.ts` (`usePxLayout`) owns
breakpoints and card widths. Brand grids go 3 → 6 columns, compat results 1 → 3,
and every wide list is centred at `PX_MAX_CONTENT` (1480) so rows never stretch.
New PhoneX screens must take widths from that hook, never from
`useWindowDimensions()` directly.

Security parity for web (must hold before the exe ships): subscription checks
stay server-side in `story-api` (never trust the client), the session JWT must
not be written to `localStorage` unencrypted without review, worker endpoints
keep their per-DID/IP rate limits, and account transfer stays blocked by the
server-side DID binding.

## Web/desktop auth entry (PhoneX)

- The web app **never opens the feed** for logged-out users: `src/features/phonex/WebAuthGate.tsx` renders a full-screen brand card (app icon + "تسجيل الدخول" / "إنشاء حساب جديد") over the shell until `hasSession` or `showLoggedOut` is true. It is mounted from `src/view/shell/index.web.tsx`.
- Gate buttons call `useLoggedOutViewControls().requestSwitchToAccount({requestedAccount: 'none' | 'new'})`, i.e. the real app login/signup screens (no separate route names exist).
- `src/view/com/util/layouts/LoggedOutLayout.tsx` uses the single-column (phone) branch on web so login/signup render as a centered card instead of the desktop split view.
- Splash: `public/index.html` `#splash` and `src/Splash.web.tsx` show `public/phonex-icon.png` (copy of `assets/favicon.png`). No butterfly SVG.

## Signing keys and device hardening

- المفاتيح في `keystore/` تُترك كما هي بقرار المالك (التوزيع عبر Play فقط،
  وتوقيع Play App Signing لدى جوجل) — لا تغيّر مسار CI أو توقيع الـ APK.
- `plugins/withAndroidSecurityHardening.js` runs at prebuild and sets
  `allowBackup=false` (a restored backup would clone a valid session onto a new
  phone and skip DID/device binding) and removes `SYSTEM_ALERT_WINDOW`.
- Subscription, trial, quota and schematic access are decided only in
  `story-api` (`requireActive`, `consumeQuota`, `/v1/file-token`). The client
  renders state; it never decides entitlement.

## Windows desktop build (`desktop/`)

The Windows app is the web export wrapped in Electron: `desktop/main.js` starts
a loopback static server over `desktop/web` (a copy of `dist/`) and loads it in
a BrowserWindow. `desktop/server.js` holds the file server so it can be tested
with plain node.

Two things break the window if they regress:

- The export uses `experiments.baseUrl=/static`, so `index.html` requests
  `/static/_expo/...` while the files sit at the bundle root. `server.js`
  strips that prefix; without it every asset 404s and the window stays blank.
- The origin is `http://127.0.0.1:47321`, a fixed port. It is the storage key
  for the session, so a random port would log the user out on every launch.

Build: push to `desktop/**` (or run the workflow manually) — the
`Build PhoneX Windows EXE` workflow exports the web bundle, runs
`electron-builder --win` on `windows-latest`, checks the asar contains
`main.js`, `preload.js` and `web/index.html`, and publishes
`PhoneX-Setup-*.exe` + `PhoneX-Portable-*.exe` to a `phonex-exe-N` release.

Local shell smoke test without Electron:

```
node -e 'require("./desktop/server").listen("./desktop/web", 0).then(s => console.log(s.address().port))'
```

Worker deploy: `Deploy story-api worker` runs on pushes touching
`story-api/**`, but it **skips silently** when the repo secret
`CLOUDFLARE_API_TOKEN` is missing (`::notice::` in the log, job still
reports success). Check the step log, not the run conclusion, before
assuming a server change is live. `wrangler deploy --dry-run` validates
the bundle without credentials, and `wrangler d1 execute story-db --local`
validates SQL against a throwaway local D1.

Commits: `.husky/pre-commit` calls `pnpm exec lint-staged`. When pnpm is
not installed the hook fails with code 127 — run `oxlint --fix` +
`prettier --write` on the changed files yourself, then commit with
`--no-verify`.

Desktop rebuilds are only triggered by `desktop/**` or the workflow file,
so bumping `desktop/package.json` version is the cheapest way to ship a
fresh web bundle (src changes alone do not rebuild the EXE).

Desktop download page: `site/index.html` is published to Cloudflare Pages
project `phonex-download` (`https://phonex-download.pages.dev`) by
`Deploy download page` on changes under `site/**`; it skips without
`CLOUDFLARE_API_TOKEN`. Both buttons point at the release tag
`phonex-exe-latest`, whose assets are re-uploaded under the fixed names
`PhoneX-Setup.exe` / `PhoneX-Portable.exe` after every EXE build, so the
URLs never change. The same build mirrors both files to R2
(`download/PhoneX-*.exe` in `s-finder`), served as standby links at
`/dl/windows/setup` and `/dl/windows/portable` on the API worker.
