// Test and smoke code calls everything and is called by nothing worth reviewing; views and reports set it apart.
const TEST_PATH = /(^|\/)(__tests__|tests?|e2e)\/|\.(test|spec)\.[cm]?[jt]sx?$|(Smoke|Perf|Live)\.(m?[jt]sx?)$|(^|\/)scripts\/[^/]*Smoke|Tests?\.cs$/
export const isTestPath = (path: string) => TEST_PATH.test(path)
