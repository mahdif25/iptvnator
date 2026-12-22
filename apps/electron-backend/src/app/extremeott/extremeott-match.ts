/**
 * Built-in matching for live channels: the same channel offered in several
 * qualities ("beIN Sports 1 HD", "beIN Sports 1 FHD", "beIN Sports 1 4K")
 * is recognised from its name. Pure rules, no network: the list itself is
 * never changed, the copies only become "Other sources" of each other.
 */
export type SourceRef = { id: number; label: string };
export type LiveName = { id: number; name: string; category: number | string };

// "AR - ", "4K-DE - ", "FR: ", "|UK| " — the provider's tag in front of the name.
const TAG = /^\s*(?:[|¦│]\s*)?([A-Z0-9][A-Z0-9+]{0,5}(?:-[A-Z0-9+]{1,6}){0,3})\s*(?:-|:|[|¦│])\s*(?=\S)/;
const QUALITY = new Set([
    '4k', '8k', 'uhd', 'fhd', 'hd', 'sd', 'hq', 'lq', 'hevc', 'h264', 'h265',
    'raw', 'hdr', '50fps', '60fps', '1080p', '1080', '720p', '720', '2160p',
    'backup', 'bkp', 'low', 'multi',
]);
/** More copies than this under one name is a shelf of event channels, not one channel. */
const MAX_COPIES = 6;

export function parseLiveName(raw: string): {
    tag: string;
    key: string;
    quality: string;
} {
    let text = String(raw ?? '');
    const tagged = TAG.exec(text);
    const tag = tagged ? tagged[1] : '';
    if (tagged) text = text.slice(tagged[0].length);
    const words = text
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[أإآٱ]/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/[^\p{L}\p{N}+]+/gu, ' ')
        .trim()
        .split(' ')
        .filter(Boolean);
    const quality: string[] = [];
    const name: string[] = [];
    for (const word of words) {
        (QUALITY.has(word) ? quality : name).push(word);
    }
    return {
        tag,
        key: name.join(' '),
        quality: quality.join(' ').toUpperCase(),
    };
}

/**
 * Groups of two to six channels with the same tag, the same name and the
 * same category, differing only in quality words. A name that is only
 * quality words or shorter than two characters is never grouped.
 */
export function groupLiveByName(items: readonly LiveName[]): SourceRef[][] {
    const byKey = new Map<string, { id: number; quality: string }[]>();
    for (const item of items) {
        const parsed = parseLiveName(item.name);
        if (parsed.key.length < 2) continue;
        const key = `${item.category}\u0000${parsed.tag}\u0000${parsed.key}`;
        const list = byKey.get(key) ?? [];
        list.push({ id: item.id, quality: parsed.quality });
        byKey.set(key, list);
    }
    const out: SourceRef[][] = [];
    for (const list of byKey.values()) {
        if (list.length < 2 || list.length > MAX_COPIES) continue;
        out.push(
            list.map((entry, index) => ({
                id: entry.id,
                label: entry.quality || `Source ${index + 1}`,
            }))
        );
    }
    return out;
}
