import { phone } from './phone'
import { createStore, useStore } from './store'

/** The phone's text size, against the standard one, whether it asks for more contrast, and how it is held: see `Pose`. */
export type Display = { scale: number; contrast: boolean; keys: number; fold: number; narrow: boolean }
const read = (): Display =>
  phone ? { scale: phone.textScale(), contrast: phone.increasedContrast(), ...phone.pose() } : { scale: 1, contrast: false, keys: 0, fold: 0, narrow: false }

export const display = createStore<Display>(read())
phone?.setOnDisplayChanged(() => display.set(read()))
export const useDisplay = () => useStore(display)

/** Bars and chips grow less than what is read, as the system's own do. */
export const CHROME_SCALE = 1.35
/** A height made for one line of text, grown with that text. */
export const useScaled = () => {
  const { scale } = useDisplay()
  return (height: number, most = Infinity) => Math.round(height * Math.min(most, Math.max(1, scale)))
}
