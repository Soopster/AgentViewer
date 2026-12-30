import { Image, View } from 'nitro-ui-renderer'
import { ImageFactory } from 'nitro-ui-renderer/hybrids'
import { useEffect, useState } from 'react'
import type { Client } from '../api/client'
import { Pressable } from './Button'
import { Sheet } from './Sheet'
import { Text } from './Text'
import { useTheme } from './theme'

type Loaded = Awaited<ReturnType<typeof ImageFactory.loadFromEncodedImageDataAsync>>
/** A decoded screenshot takes several megabytes, so only the newest few are held. */
const MOST = 8
const held = new Map<string, Promise<Loaded>>()

function load(client: Client, path: string): Promise<Loaded> {
  const key = `${client.origin}${path}`
  const found = held.get(key)
  if (found) {
    held.delete(key)
    held.set(key, found)
    return found
  }
  const made = client.bytes(path).then((data) => ImageFactory.loadFromEncodedImageDataAsync(data))
  held.set(key, made)
  // A failure is asked for again the next time the picture is shown.
  made.catch(() => {
    if (held.get(key) === made) held.delete(key)
  })
  if (held.size > MOST) held.delete(held.keys().next().value!)
  return made
}

/** A picture from a conversation, cropped to a set height. Pressing it shows all of it. */
export function Picture({ client, path }: { client: Client; path: string }) {
  const theme = useTheme()
  const [image, setImage] = useState<Loaded | null>(null)
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    let gone = false
    load(client, path).then(
      (made) => {
        if (!gone) setImage(made)
      },
      () => {
        if (!gone) setFailed(true)
      },
    )
    return () => {
      gone = true
    }
  }, [client, path])
  return (
    <Pressable
      label="Picture"
      disabled={!image}
      onPress={() => setOpen(true)}
      layout={{ height: 170, marginHorizontal: 18, marginVertical: 8, borderWidth: 1, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}
      style={{ background: theme.card, borderColor: theme.border, cornerRadius: 20 }}
    >
      {image ? (
        <Image image={image} resizeMode="cover" layout={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
      ) : (
        <Text fontSize={13} color={theme.muted}>
          {failed ? 'This picture could not be loaded.' : 'Loading picture…'}
        </Text>
      )}
      {open && image ? (
        <Sheet title="Picture" height={1} scrolls={false} onClose={() => setOpen(false)}>
          <View layout={{ flex: 1, padding: 12, paddingBottom: 40 }}>
            <Image image={image} resizeMode="contain" layout={{ flex: 1 }} />
          </View>
        </Sheet>
      ) : null}
    </Pressable>
  )
}
