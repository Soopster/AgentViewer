/** Slower than this is worth a look even in a development build. */
const WORTH_A_LOOK_MS = 50

/**
 * The first rows of a new list are timed together with the first render of their screen, and development code is slow
 * at both: they take 8 to 13 ms, or up to 40 as the app launches, where other rows take 1 to 2. Nitro UI warns from 8.3 ms, over the bottom of the app.
 * Only that hint is held back, and only below the limit above.
 */
if (__DEV__) {
  const warn = console.warn
  console.warn = (...args: unknown[]) => {
    const took = typeof args[0] === 'string' ? /^\[List\] Binding row type .* took ([\d.]+) ms/.exec(args[0])?.[1] : undefined
    if (took === undefined || Number(took) >= WORTH_A_LOOK_MS) warn(...args)
  }
}
