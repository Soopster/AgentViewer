// Provider architecture extraction: SDK behavior preserved from the session backend.
import { INDEXABLE_PROVIDER_IDS } from "./extensions/providers/catalog";
import { isProviderDisabled } from "./providerInstances";
import { mapConcurrent } from "./adapters/shared";
import { runReportProcess, worksInOwnProcess } from "./ownProcess";
import type { AgentProvider, Session } from "./types";
import { clearPersistedSessionIndex, readPersistedIndexStats, type PersistedIndexStats } from "./sessionPersistence";
// The read half of this router lives in lib/sessionReads.ts, which deliberately
// imports no provider client, SDK, or send-path module: reading a session used
// to evaluate the machinery for sending one (~72MB of footprint against ~16MB),
// and the TUI's transcript Worker is a separate JS VM that only ever reads.
// Re-exported here so every existing caller of sessionBackend is unaffected.
import { clearPersistedSessionListSignatures, listViewSessionMessages, listViewSessions } from "./sessionReads";
export type RebuildSessionIndexParams = {
    provider?: AgentProvider | 'all';
    dir?: string;
    includeWorktrees?: boolean;
    /** The index was already emptied by the process asking for this. */
    cleared?: boolean;
};
export type SessionIndexRebuildError = {
    provider: AgentProvider;
    sessionId?: string;
    message: string;
};
export type SessionIndexRebuildResult = {
    startedAt: string;
    finishedAt: string;
    provider: AgentProvider | 'all';
    scannedProviders: AgentProvider[];
    sessions: number;
    messages: number;
    errors: SessionIndexRebuildError[];
    stats: PersistedIndexStats;
};
export const INDEX_REBUILD_PROVIDERS = [...INDEXABLE_PROVIDER_IDS];
export const INDEX_REBUILD_PAGE_SIZE = 500;
export const INDEX_REBUILD_MESSAGE_LIMIT = 100000;
export const INDEX_REBUILD_MESSAGE_CONCURRENCY = 4;
export async function listProviderSessionsForIndex(params: {
    provider: AgentProvider;
    dir?: string;
    includeWorktrees: boolean;
}): Promise<Session[]> {
    const byKey = new Map<string, Session>();
    let offset = 0;
    while (true) {
        const page = await listViewSessions({
            limit: INDEX_REBUILD_PAGE_SIZE,
            offset,
            dir: params.dir,
            includeWorktrees: params.includeWorktrees,
            provider: params.provider,
        });
        for (const session of page) {
            byKey.set(`${session.provider ?? params.provider}:${session.sessionId}`, {
                ...session,
                provider: session.provider ?? params.provider,
            });
        }
        if (page.length < INDEX_REBUILD_PAGE_SIZE)
            break;
        offset += page.length;
    }
    return [...byKey.values()];
}
export async function rebuildViewSessionIndex(params: RebuildSessionIndexParams = {}): Promise<SessionIndexRebuildResult> {
    const provider = params.provider ?? 'all';
    const includeWorktrees = params.includeWorktrees !== false;
    const scannedProviders = provider === 'all' ? INDEX_REBUILD_PROVIDERS.filter((id) => !isProviderDisabled(id)) : [provider];
    const startedAt = new Date().toISOString();
    const errors: SessionIndexRebuildError[] = [];
    let sessionCount = 0;
    let messageCount = 0;
    // Clearing deletes the database, so only the process that asked does it: another's would be left
    // open on the deleted one, and write there.
    if (!params.cleared) {
        await clearPersistedSessionIndex();
        clearPersistedSessionListSignatures();
    }
    if (worksInOwnProcess()) {
        let result: SessionIndexRebuildResult | null = null;
        const ran = await runReportProcess(['index', JSON.stringify({ ...params, cleared: true })], (value) => { if (value.finishedAt) result = value as SessionIndexRebuildResult; });
        if (ran && result) return result;
    }
    for (const currentProvider of scannedProviders) {
        let sessions: Session[];
        try {
            sessions = await listProviderSessionsForIndex({
                provider: currentProvider,
                dir: params.dir,
                includeWorktrees,
            });
            sessionCount += sessions.length;
        }
        catch (err) {
            errors.push({
                provider: currentProvider,
                message: err instanceof Error ? err.message : String(err),
            });
            continue;
        }
        const results = await mapConcurrent(sessions, INDEX_REBUILD_MESSAGE_CONCURRENCY, async (session) => {
            try {
                const messages = await listViewSessionMessages(session.sessionId, { limit: INDEX_REBUILD_MESSAGE_LIMIT, offset: 0 }, session.provider ?? currentProvider);
                return { ok: true as const, count: messages.length };
            }
            catch (err) {
                return {
                    ok: false as const,
                    provider: session.provider ?? currentProvider,
                    sessionId: session.sessionId,
                    message: err instanceof Error ? err.message : String(err),
                };
            }
        });
        for (const result of results) {
            if (result.ok) {
                messageCount += result.count;
            }
            else {
                errors.push({
                    provider: result.provider,
                    sessionId: result.sessionId,
                    message: result.message,
                });
            }
        }
    }
    const stats = await readPersistedIndexStats({ provider, dir: params.dir, includeWorktrees });
    return {
        startedAt,
        finishedAt: new Date().toISOString(),
        provider,
        scannedProviders,
        sessions: sessionCount,
        messages: messageCount,
        errors,
        stats,
    };
}
