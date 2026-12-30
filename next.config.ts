import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // Traces a pruned production node_modules for packaging (e.g. the Tauri
  // desktop sidecar); keep serverExternalPackages/node:sqlite indirection
  // working under standalone tracing — see docs/notes/search-index.md.
  output: 'standalone',
  poweredByHeader: false,
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          { key: 'Permissions-Policy', value: 'camera=(), geolocation=(), payment=(), usb=()' },
        ],
      },
    ]
  },
  outputFileTracingIncludes: {
    // Read by path when Playwright starts, which the tracing does not see.
    '/api/browser': ['./node_modules/playwright-core/browsers.json'],
    '/api/proof': ['./lib/proof/*.mjs'],
    // Code Graph loads its grammar wasm by path at run time.
    '/api/code-graph': ['./tui/tree-sitter-assets/{typescript,typescriptreact,javascript,csharp,python,go,rust}/*.wasm'],
    // The SDK resolves its optional platform package at runtime.
    '/api/sessions': [
      `./node_modules/@microsoft/copilot-sdk-${process.platform}*-${process.arch}/**/*`,
      './tui/tree-sitter-assets/{typescript,typescriptreact,javascript,csharp,python,go,rust}/*.wasm',
    ],
    // The editor resolves this native server at runtime; static tracing cannot
    // infer the platform-specific package name from the native resolver.
    '/api/editor/lsp': [`./node_modules/@typescript/typescript-${process.platform}-${process.arch}/**/*`],
  },
  // Non-packaging directories the tracer otherwise sweeps into the
  // standalone output: .brumby-data is gitignored runtime state
  // (search index, coord worktrees, tags) whose nested worktree symlinks
  // fail to copy; .git and src-tauri/** are source-control/build-tool
  // metadata, and src-tauri/resources + src-tauri/target/release are this
  // same standalone output from a *previous* build, so leaving them
  // unexcluded lets each rebuild sweep up the last one's artifacts —
  // confirmed by finding a stray .git/info/exclude nested three levels
  // deep inside a rebuilt src-tauri/resources/next-standalone/.
  // Matched against every route and the instrumentation hook, so `**` rather
  // than `*`. Agent checkouts under .claude hold thousands of files, and
  // .brumby-data holds the remote-access credential: neither may be
  // traced into the packaged output.
  outputFileTracingExcludes: {
    '**': ['.brumby-data/**', '.brumby-worktrees/**', '.claude/**', '.opencode/**', '.git/**', '.remember/**', 'src-tauri/**', 'design/**'],
  },
  experimental: {
    optimizePackageImports: ['lucide-react', 'recharts'],
    // Turbopack holds the dev compile graph in memory (~2GB here) unless it can
    // evict it to its disk cache. 'full' evicts after every write to disk;
    // 'auto' was seen to stay at 1.6GB.
    turbopackFileSystemCacheForDev: true,
    turbopackMemoryEviction: 'full',
    // Styles and loaders run in threads of Bun. By default Turbopack starts `node` for them.
    turbopackPluginRuntimeStrategy: 'workerThreads',
    // Source maps that packages ship with their own files.
    turbopackInputSourceMaps: false,
    // Server source maps cost about 270 MiB of dev server memory. Set the
    // variable to debug a server stack trace against its source.
    serverSourceMaps: process.env.BRUMBY_SERVER_SOURCE_MAPS === '1',
  },
  logging: {
    browserToTerminal: 'warn',
  },
  devIndicators: false,
  turbopack: {
    rules: {
      '**/plugins/themes-*/manifest.ts': { condition: 'browser', loaders: ['./lib/build/strip-theme-payload-loader.cjs'], as: '*.ts' },
    },
  },
  // Keep agent SDKs as server-side externals — they use Node.js APIs and native
  // modules (filesystem, process spawning, Koffi) that Turbopack cannot bundle.
  serverExternalPackages: [
    'playwright-core',
    '@lydell/node-pty',
    // Loads grammar .wasm files by path at runtime (lib/codeGraph/parse.ts); bundling would not carry them.
    'web-tree-sitter',
    '@anthropic-ai/claude-agent-sdk',
    '@earendil-works/pi-coding-agent',
    '@earendil-works/pi-agent-core',
    '@earendil-works/pi-ai',
    '@microsoft/copilot-sdk',
  ],
}

export default nextConfig
