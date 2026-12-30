export declare const TUI_ALLOCATOR_ENV: Readonly<Record<string, string>>
export declare function withTuiAllocatorEnv(env: Record<string, string | undefined>, engine?: Record<string, string>): NodeJS.ProcessEnv
export declare function dropTuiAllocatorEnv(env?: Record<string, string | undefined>): Record<string, string>
export declare function ownRuntimeEnv(): Record<string, string>
export const TUI_ENGINE_ENV: Readonly<Record<string, string>>
