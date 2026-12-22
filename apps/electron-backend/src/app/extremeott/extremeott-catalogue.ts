/**
 * The paired line's lists from the ExtremeOTT panel: already limited to the
 * line's provider, packs and "Select Channels" choice, with the owner's
 * merged channels and the other copies of each film and series.
 */
import { getPaired } from './extremeott-api';
import { setLiveSourceGroups } from './extremeott-live-sources';

export type Kind = 'live' | 'movie' | 'series';
/** [id, name, categoryId, num, icon, extra, added?, genre?] */
type Item = [number, string, number, number, string, string, number?, string?];
export type SourceRef = { id: number; label: string };

export interface Catalogue {
    version: number;
    categories: [number, string][];
    items: Item[];
    /** Every group of copies; an item belongs to at most one group. */
    groups: SourceRef[][];
}

const TTL_MS = 60_000;
const cache = new Map<Kind, { at: number; data: Catalogue }>();
const pending = new Map<Kind, Promise<Catalogue>>();

interface LayoutWire {
    categories?: [number, string, number[]][];
    groups?: [string, number, [number, string][]][];
}

/** Merged channels: one entry per group (its first source), copies kept as other sources. */
function applyLayout(
    categories: [number, string][],
    items: Item[],
    layout: LayoutWire | undefined
): Pick<Catalogue, 'categories' | 'items' | 'groups'> {
    if (!layout?.groups?.length && !layout?.categories?.length) {
        return { categories, items, groups: [] };
    }
    const mergedInto = new Map<number, number>();
    for (const [id, , sources] of layout.categories ?? []) {
        for (const source of sources ?? []) mergedInto.set(source, id);
    }
    const outCategories: [number, string][] = [
        ...(layout.categories ?? []).map(
            ([id, name]) => [id, name] as [number, string]
        ),
        ...categories.filter(([id]) => !mergedInto.has(id)),
    ];
    const byId = new Map(items.map((item) => [item[0], item]));
    const hidden = new Set<number>();
    const head = new Map<number, { name: string; category: number }>();
    const groups: SourceRef[][] = [];
    for (const [name, category, sources] of layout.groups ?? []) {
        const playable = (sources ?? []).filter(([id]) => byId.has(id));
        if (!playable.length) continue;
        head.set(playable[0][0], { name, category });
        for (const [id] of playable.slice(1)) hidden.add(id);
        if (playable.length > 1) {
            groups.push(playable.map(([id, label]) => ({ id, label })));
        }
    }
    const outItems = items
        .filter((item) => !hidden.has(item[0]))
        .map((item) => {
            const merged = head.get(item[0]);
            const category = merged?.category ?? item[2];
            const next = [...item] as Item;
            if (merged) next[1] = merged.name;
            next[2] = mergedInto.get(category) ?? category;
            return next;
        });
    return { categories: outCategories, items: outItems, groups };
}

async function load(kind: Kind): Promise<Catalogue> {
    const data = await getPaired('/catalogue', {
        kind,
        ...(kind === 'live' ? {} : { sources: 1 }),
    });
    const categories = (data?.categories ?? []) as [number, string][];
    const items = (data?.items ?? []) as Item[];
    const version = Number(data?.version ?? 0);
    if (kind === 'live') {
        const live = applyLayout(categories, items, data?.layout);
        setLiveSourceGroups(live.groups);
        return { version, ...live };
    }
    const groups = ((data?.sources ?? []) as [number, string][][]).map(
        (group) => group.map(([id, label]) => ({ id, label }))
    );
    return { version, categories, items, groups };
}

export function catalogue(kind: Kind): Promise<Catalogue> {
    const hit = cache.get(kind);
    if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.data);
    let request = pending.get(kind);
    if (!request) {
        request = load(kind)
            .then((data) => {
                cache.set(kind, { at: Date.now(), data });
                return data;
            })
            .finally(() => pending.delete(kind));
        pending.set(kind, request);
    }
    return request;
}

export function forgetCatalogues(): void {
    cache.clear();
}

/** The other copies of one channel, film or series (empty when it has none). */
export async function otherSources(
    kind: Kind,
    id: number
): Promise<SourceRef[]> {
    const { groups } = await catalogue(kind);
    const group = groups.find((entry) => entry.some((s) => s.id === id));
    return group ? group.filter((s) => s.id !== id) : [];
}
