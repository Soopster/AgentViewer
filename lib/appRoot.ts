/**
 * The folder with Brumby's own files (`lib`, `tui`, `plugins`, `node_modules`). The current folder is where its data goes,
 * and the two differ when it is started from another folder. `next dev` only runs in a checkout, so there an inherited
 * BRUMBY_ROOT, which names the copy that started the shell, is not used.
 */
export const appRoot = (): string => (process.env.NODE_ENV !== 'development' && process.env.BRUMBY_ROOT) || process.cwd()
