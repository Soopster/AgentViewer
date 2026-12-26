export declare const TUI_ALLOCATOR_ENV: Readonly<Record<string, string>>
export declare function withTuiAllocatorEnv(env: Record<string, string | undefined>): NodeJS.ProcessEnv
export declare function dropTuiAllocatorEnv(env?: Record<string, string | undefined>): void
