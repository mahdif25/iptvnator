/**
 * What the app adds on top of the Server's own lists for the paired line.
 * The lists themselves come straight from the Server, already limited to
 * what the line is configured to see; from the panel comes only the small
 * layout of channels the owner merged by hand (a few KB, no lists).
 */
import { XtreamCodeActions } from '@iptvnator/shared/interfaces';
import { getPaired } from './extremeott-api';
import {
    hasLiveGroups,
    setMatchedLiveGroups,
    setMergedLiveGroups,
} from './extremeott-live-sources';
import { SourceRef, groupLiveByName } from './extremeott-match';
import { pairedServerUrl } from './extremeott-hosts';
import { savedConfig } from './extremeott-session';

export interface LayoutWire {
    categories?: [number, string, number[]][];
    groups?: [string, number, [number, string][]][];
}
type Row = Record<string, unknown>;

let cached: { version: number; layout: LayoutWire | null } | null = null;
let pending: Promise<LayoutWire | null> | null = null;

const isEmpty = (layout: LayoutWire | null | undefined) =>
    !layout?.groups?.length && !layout?.categories?.length;

/** The owner's merged channels for this line, or null (none, or the panel did not answer). */
export function layout(): Promise<LayoutWire | null> {
    const version = Number(savedConfig()?.playlistVersion ?? 0);
    if (cached && cached.version === version) {
        return Promise.resolve(cached.layout);
    }
    pending ??= getPaired('/layout')
        .then((data) => {
            const found = (data?.layout ?? null) as LayoutWire | null;
            cached = { version, layout: isEmpty(found) ? null : found };
            return cached.layout;
        })
        .catch(() => null)
        .finally(() => {
            pending = null;
        });
    return pending;
}

export function forgetLayout(): void {
    cached = null;
}

const isLiveStreams = (action?: string) =>
    action === XtreamCodeActions.GetLiveStreams;
const isLiveCategories = (action?: string) =>
    action === XtreamCodeActions.GetLiveCategories;

/**
 * The request to send to the Server. With merged channels a category may
 * hold channels of other categories, so the whole live list is asked for
 * and the category is cut out afterwards.
 */
export async function listParams(
    params: Record<string, string>
): Promise<Record<string, string>> {
    if (!isLiveStreams(params?.action) || !params.category_id) return params;
    if (!(await layout())) return params;
    const { category_id: _dropped, ...rest } = params;
    return rest;
}

/** Pure: merged categories first, the Server's own categories that were not merged after them. */
export function mergeCategories(rows: Row[], wire: LayoutWire): Row[] {
    const mergedAway = new Set<number>();
    for (const [, , sources] of wire.categories ?? []) {
        for (const source of sources ?? []) mergedAway.add(Number(source));
    }
    return [
        ...(wire.categories ?? []).map(([id, name]) => ({
            category_id: String(id),
            category_name: name,
            parent_id: 0,
        })),
        ...rows.filter((row) => !mergedAway.has(Number(row['category_id']))),
    ];
}

/** Pure: one channel per merged group (its first playable source), the copies kept as its other sources. */
export function mergeChannels(
    rows: Row[],
    wire: LayoutWire
): { rows: Row[]; groups: SourceRef[][] } {
    const categoryOf = new Map<number, number>();
    for (const [id, , sources] of wire.categories ?? []) {
        for (const source of sources ?? []) categoryOf.set(Number(source), id);
    }
    const present = new Set(rows.map((row) => Number(row['stream_id'])));
    const hidden = new Set<number>();
    const head = new Map<number, { name: string; category: number }>();
    const groups: SourceRef[][] = [];
    for (const [name, category, sources] of wire.groups ?? []) {
        const playable = (sources ?? []).filter(([id]) => present.has(id));
        if (!playable.length) continue;
        head.set(playable[0][0], { name, category });
        for (const [id] of playable.slice(1)) hidden.add(id);
        if (playable.length > 1) {
            groups.push(playable.map(([id, label]) => ({ id, label })));
        }
    }
    const out = rows
        .filter((row) => !hidden.has(Number(row['stream_id'])))
        .map((row) => {
            const merged = head.get(Number(row['stream_id']));
            const own = merged?.category ?? Number(row['category_id']);
            const category = categoryOf.get(own) ?? own;
            if (!merged && category === Number(row['category_id'])) return row;
            return {
                ...row,
                ...(merged ? { name: merged.name } : {}),
                category_id: String(category),
                category_ids: [category],
            };
        });
    return { rows: out, groups };
}

function matchByName(part: string, rows: Row[]): void {
    setMatchedLiveGroups(
        part,
        groupLiveByName(
            rows.map((row) => ({
                id: Number(row['stream_id']),
                name: String(row['name'] ?? ''),
                category: String(row['category_id'] ?? ''),
            }))
        )
    );
}

/** The Server's answer for the paired line, with the app's own additions for live channels. */
export async function shapeList(
    asked: Record<string, string>,
    payload: unknown
): Promise<unknown> {
    const action = asked?.action;
    if (!Array.isArray(payload)) return payload;
    if (!isLiveStreams(action) && !isLiveCategories(action)) return payload;
    const wire = await layout();
    if (isLiveCategories(action)) {
        return wire ? mergeCategories(payload as Row[], wire) : payload;
    }
    let rows = payload as Row[];
    const wanted = asked.category_id;
    if (wire) {
        const merged = mergeChannels(rows, wire);
        setMergedLiveGroups(merged.groups);
        rows = wanted
            ? merged.rows.filter((row) => String(row['category_id']) === wanted)
            : merged.rows;
    } else {
        setMergedLiveGroups([]);
    }
    matchByName(wanted ? `c${wanted}` : 'all', rows);
    return rows;
}

/**
 * After a restart the app shows its saved list without asking the Server,
 * so the channel groups are built once from the Server's live list.
 */
export async function ensureLiveGroups(): Promise<void> {
    if (hasLiveGroups()) return;
    const config = savedConfig();
    const line = config?.line;
    const base = pairedServerUrl(config?.serverHost ?? '');
    if (!base || !line?.username || !line?.password) return;
    try {
        const url = new URL(base + '/player_api.php');
        url.searchParams.set('username', line.username);
        url.searchParams.set('password', line.password);
        url.searchParams.set('action', XtreamCodeActions.GetLiveStreams);
        const response = await fetch(url, {
            signal: AbortSignal.timeout(20_000),
        });
        if (!response.ok) return;
        await shapeList(
            { action: XtreamCodeActions.GetLiveStreams },
            await response.json()
        );
    } catch {
        // No groups this time; the next loaded list builds them.
    }
}
