/**
 * ExtremeOTT account bridge exposed by the desktop preload
 * (`window.extremeott`). Absent in the browser build.
 */
export interface ExtremeOttAccount {
    serverUrl: string;
    username: string;
    password: string;
    status: string;
    expiresAt: string | null;
    maxConnections: number;
}

export type ExtremeOttKind = 'live' | 'movie' | 'series';
export interface ExtremeOttSource {
    id: number;
    label: string;
}

type Failure = { ok: false; error: string; code: string };
type Paired = { ok: true; status: 'paired'; account: ExtremeOttAccount | null };

export interface ExtremeOttBridge {
    status(): Promise<{ account: ExtremeOttAccount | null }>;
    pairStart(): Promise<
        | {
              ok: true;
              code: string;
              verifyUrl: string;
              qrUrl: string;
              expiresInS: number;
          }
        | Failure
    >;
    pairPoll(): Promise<
        Paired | { ok: true; status: 'pending' | 'expired' } | Failure
    >;
    login(username: string, password: string): Promise<Paired | Failure>;
    unpair(): Promise<{ ok: true }>;
    sources(kind: ExtremeOttKind, id: number): Promise<ExtremeOttSource[]>;
    /** A merged channel's sources (the shown one first) and the one in use; null when it has none. */
    liveSources(id: number): Promise<{
        head: number;
        sources: ExtremeOttSource[];
        current: number;
    } | null>;
    pickLiveSource(head: number, id: number): Promise<boolean>;
    check(): Promise<void>;
    watchStatus(): Promise<{ ok: boolean; result?: { blocked?: boolean } }>;
    watchContinue(): Promise<{ ok: boolean; result?: { continued?: boolean } }>;
    onChanged(
        listener: (change: { reason: string; id?: number }) => void
    ): () => void;
}

export const EXTREMEOTT_SOURCE_TITLE = 'ExtremeOTT';

export function extremeOttBridge(): ExtremeOttBridge | null {
    return (
        (globalThis as { extremeott?: ExtremeOttBridge }).extremeott ?? null
    );
}

/** True when a saved source is the paired ExtremeOTT line. */
export function isExtremeOttSource(
    source: { username?: string; password?: string } | null | undefined,
    account: ExtremeOttAccount | null | undefined
): boolean {
    return (
        !!account &&
        !!source?.username &&
        source.username === account.username &&
        source.password === account.password
    );
}
