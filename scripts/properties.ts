// Rules that must hold for any input, tried on many made-up ones (fast-check). A failure prints the smallest input it could find.
//   PROPERTY_SEED=1 PROPERTY_RUNS=5000 bun scripts/<name>PropertiesSmoke.ts   other inputs, and more of them
import * as fc from 'fast-check'

/** The same inputs at every run unless told otherwise, so that a push never fails for something it did not change. CI looks at new ones weekly. */
const seed = Number(process.env.PROPERTY_SEED ?? 1)
const factor = Number(process.env.PROPERTY_RUNS ?? 300) / 300

export async function rule<T extends [unknown, ...unknown[]]>(
  name: string,
  inputs: { [K in keyof T]: fc.Arbitrary<T[K]> },
  holds: (...values: T) => void | Promise<void>,
  runs = 300,
): Promise<void> {
  try {
    const property = fc.asyncProperty(fc.tuple(...inputs) as unknown as fc.Arbitrary<T>, async (values) => holds(...values))
    await fc.assert(property, { seed, numRuns: Math.ceil(runs * factor) })
  } catch (error) {
    throw new Error(`Does not always hold: ${name}\n${error instanceof Error ? error.message : String(error)}`, { cause: error })
  }
}
