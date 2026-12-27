export declare const TUI_ALLOCATOR_ENV: Readonly<Record<string, string>>
export declare function withTuiAllocatorEnv(env: Record<string, string | undefined>, engine?: Record<string, string>): NodeJS.ProcessEnv
export declare function dropTuiAllocatorEnv(env?: Record<string, string | undefined>): void
export const TUI_ENGINE_ENV: Readonly<Record<string, string>>
export function withWebAllocatorEnv(env: Record<string, string | undefined>): NodeJS.ProcessEnv
export const WEB_NODE_ARGS: readonly string[]
