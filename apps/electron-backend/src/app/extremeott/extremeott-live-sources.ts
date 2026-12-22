/**
 * "Other sources" of a merged live channel. The list shows one channel (its
 * first source); the source actually opened is chosen here, in the address,
 * so every player follows it and the app's own playback code is untouched.
 */
import { SourceRef } from './extremeott-catalogue';
import { isOwnLineUrl } from './extremeott-pass';
import { savedConfig } from './extremeott-session';

const LIVE_ID = /^(https?:\/\/[^/?#]+\/(?:live\/)?[^/?#]+\/[^/?#]+\/)(\d+)(\.[A-Za-z0-9]+)?(\?[^#]*)?(#.*)?$/;
/** A refused or missing source moves on; a busy or locked line (401/403/456) would fail on every source. */
const MOVE_ON = (status: number) => status === 404 || status >= 500;
const RETRY_WINDOW_MS = 60_000;

let groups = new Map<number, SourceRef[]>();
let headOf = new Map<number, number>();
const chosen = new Map<number, number>();
const tried = new Map<number, { at: number; ids: Set<number> }>();

/** Called whenever the live list is loaded: group[0] is the channel shown in the list. */
export function setLiveSourceGroups(list: SourceRef[][]): void {
    groups = new Map();
    headOf = new Map();
    for (const group of list) {
        if (group.length < 2) continue;
        groups.set(group[0].id, group);
        for (const source of group) headOf.set(source.id, group[0].id);
    }
    for (const [head, id] of chosen) {
        if (!groups.get(head)?.some((source) => source.id === id)) {
            chosen.delete(head);
        }
    }
}

export function liveSources(id: number): {
    head: number;
    sources: SourceRef[];
    current: number;
} | null {
    const head = headOf.get(Number(id));
    const sources = head == null ? undefined : groups.get(head);
    if (head == null || !sources) return null;
    return { head, sources, current: chosen.get(head) ?? head };
}

export function pickLiveSource(head: number, id: number): boolean {
    const sources = groups.get(Number(head));
    if (!sources?.some((source) => source.id === Number(id))) return false;
    if (Number(id) === Number(head)) chosen.delete(Number(head));
    else chosen.set(Number(head), Number(id));
    tried.delete(Number(head));
    return true;
}

function ownLiveId(url: string): RegExpExecArray | null {
    const line = savedConfig()?.line;
    if (!isOwnLineUrl(url, line?.username, line?.password)) return null;
    const match = LIVE_ID.exec(url);
    return match && !/\/(?:movie|series|timeshift)\//i.test(match[1])
        ? match
        : null;
}

/** The address of the chosen source for a merged channel; other addresses are returned unchanged. */
export function liveSourceUrl(url: string): string {
    const match = ownLiveId(url);
    if (!match) return url;
    const target = chosen.get(Number(match[2]));
    if (!target) return url;
    return `${match[1]}${target}${match[3] ?? ''}${match[4] ?? ''}${match[5] ?? ''}`;
}

/**
 * A source that answered "not here": the channel moves to its next source,
 * each source at most once a minute. Returns the channel's id when it moved.
 */
export function liveSourceFailed(url: string, status: number): number | null {
    if (!MOVE_ON(status)) return null;
    const match = ownLiveId(url);
    if (!match) return null;
    const failed = Number(match[2]);
    const head = headOf.get(failed);
    const sources = head == null ? undefined : groups.get(head);
    if (head == null || !sources) return null;
    let state = tried.get(head);
    if (!state || Date.now() - state.at > RETRY_WINDOW_MS) {
        state = { at: Date.now(), ids: new Set() };
        tried.set(head, state);
    }
    state.ids.add(failed);
    const next = sources.find((source) => !state.ids.has(source.id));
    if (!next) return null;
    if (next.id === head) chosen.delete(head);
    else chosen.set(head, next.id);
    return head;
}
