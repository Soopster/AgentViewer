import type { QrScannerState } from 'app-appplatform'
import { Linking } from 'nitro-links'
import { useSafeAreaInsets, View } from 'nitro-ui-renderer'
import { Text } from '../ui/Text'
import { useState } from 'react'
import { parsePairingLink } from '../api/pairing'
import { Button } from '../ui/Button'
import { GlassButton } from '../ui/Glass'
import { QrScanner } from '../ui/QrScanner'

const HINT: Record<QrScannerState, string> = {
  starting: 'Starting the camera…',
  scanning: 'On your computer open Remote access, choose Phone app, and point the camera at the code.',
  denied: 'Brumby is not allowed to use the camera. Turn on Camera for Brumby in Settings.',
  unavailable: 'This device has no camera to scan with. Paste the pairing link instead.',
}
/** The camera is behind this screen, so its colours do not follow the theme. */
const WHITE = '#ffffff'

export function Scanner({ onLink, onClose }: { onLink: (link: string) => void; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  const [state, setState] = useState<QrScannerState>('starting')
  const [problem, setProblem] = useState<string | null>(null)
  const [found, setFound] = useState(false)
  const scanned = (text: string) => {
    if (found) return
    try {
      parsePairingLink(text)
    } catch (reason) {
      setProblem(
        /^(https?|brumby):/i.test(text) && reason instanceof Error && /HTTPS/.test(reason.message) ? reason.message : 'That is not a Brumby pairing code.',
      )
      return
    }
    setFound(true)
    onLink(text)
  }
  return (
    <View layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} style={{ background: '#000000' }}>
      <QrScanner active={!found} onScan={scanned} onState={setState} />
      <View layout={{ flex: 1, paddingTop: insets.top + 8, paddingHorizontal: 20, paddingBottom: insets.bottom + 16, justifyContent: 'space-between' }}>
        <GlassButton icon="close" label="Close" onPress={onClose} />
        {state === 'scanning' ? (
          <View layout={{ width: 250, height: 250, alignSelf: 'center', borderWidth: 3 }} style={{ borderColor: WHITE, cornerRadius: 36 }} />
        ) : null}
        <View layout={{ padding: 18, gap: 14 }} style={{ background: '#000000b8', cornerRadius: 26 }}>
          <Text fontSize={16} fontWeight="medium" color={WHITE} textAlign="center">
            {(state === 'scanning' && problem) || HINT[state]}
          </Text>
          {state === 'denied' ? (
            <Button
              label="Open Settings"
              tone="primary"
              onPress={() => {
                Linking.openURL('app-settings:').catch(() => setProblem(null))
              }}
            />
          ) : null}
          {state === 'denied' || state === 'unavailable' ? <Button label="Paste a link" onPress={onClose} /> : null}
        </View>
      </View>
    </View>
  )
}
