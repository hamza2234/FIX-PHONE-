import {render, screen} from '@testing-library/react-native'

import {HomeScreen} from '.'

let mockIsNative = true

jest.mock('#/env', () => ({
  get IS_NATIVE() {
    return mockIsNative
  },
  get IS_WEB() {
    return !mockIsNative
  },
}))

jest.mock('#/view/screens/Home', () => {
  const {Text} =
    jest.requireActual<typeof import('react-native')>('react-native')
  return {HomeScreen: () => <Text>legacy home</Text>}
})

jest.mock('./Home', () => {
  const {Text} =
    jest.requireActual<typeof import('react-native')>('react-native')
  return {HomeScreen: () => <Text>following v2 home</Text>}
})

const props = {} as React.ComponentProps<typeof HomeScreen>

describe.each([
  {platform: 'native', isNative: true},
  {platform: 'web', isNative: false},
])('HomeScreen on $platform', ({isNative}) => {
  beforeEach(() => {
    mockIsNative = isNative
  })

  /* مسار Following v2 لم يعد يُستخدم: الرئيسية شاشة واحدة («فور يو»). */
  it('renders the single For You home', () => {
    render(<HomeScreen {...props} />)

    expect(screen.getByText('legacy home')).toBeTruthy()
    expect(screen.queryByText('following v2 home')).toBeNull()
  })
})
