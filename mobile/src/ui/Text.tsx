import { Text as NativeText, TextInput as NativeInput, type TextInputRef } from 'nitro-ui-renderer'
import { useLayoutEffect, useRef, type ComponentProps, type Ref } from 'react'
import { CHROME_SCALE, useDisplay } from '../state/display'
import { phone } from '../state/phone'

type Props = ComponentProps<typeof NativeText> & {
  /** Part of a bar or chip, which grows less. */
  chrome?: boolean
  /** VoiceOver can jump from heading to heading. */
  heading?: boolean
}

/** Text at the size chosen in the phone's settings. Nitro UI's own does not follow it. */
export function Text({ fontSize = 17, lineHeight, chrome = false, heading = false, ...props }: Props) {
  const { scale } = useDisplay()
  const by = chrome ? Math.min(CHROME_SCALE, scale) : scale
  const view = useRef<Parameters<NonNullable<typeof phone>['describeView']>[0] | null>(null)
  useLayoutEffect(() => {
    if (heading && view.current) phone?.describeView(view.current, '', '', 'header', false, false)
  }, [heading])
  // Said outright, because it may need a second line at a larger size. A caller that never does asks for `core-text`.
  const text = {
    iosRenderer: 'label',
    ...props,
    fontSize: fontSize * by,
    ...(lineHeight ? { lineHeight: Math.round(lineHeight * by) } : {}),
    ...(heading
      ? {
          ref: (next: typeof view.current) => {
            view.current = next
          },
        }
      : {}),
  } as ComponentProps<typeof NativeText>
  return <NativeText {...text} />
}

/** A text box at the phone's text size. Its placeholder disappears when typing, so VoiceOver gets a name. */
export function TextInput({ ref, name, ...props }: Omit<ComponentProps<typeof NativeInput>, 'ref'> & { ref?: Ref<TextInputRef>; name?: string }) {
  const { scale } = useDisplay()
  const view = useRef<TextInputRef | null>(null)
  const label = name ?? props.placeholder ?? ''
  // A new placeholder also becomes the name, so the name is given again after one.
  useLayoutEffect(() => {
    if (view.current) phone?.describeInput(view.current as never, label, 17 * scale)
  }, [label, props.placeholder, scale])
  const input = {
    ...props,
    ref: (next: TextInputRef | null) => {
      view.current = next
      if (typeof ref === 'function') ref(next)
      else if (ref) ref.current = next
    },
  } as ComponentProps<typeof NativeInput>
  return <NativeInput {...input} />
}
