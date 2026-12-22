/**
 * The Server address the paired line uses right now: the fast address for
 * our own apps first, then the line's other addresses. An address that did
 * not answer rests for five minutes, so lists and video move on by themselves.
 */
import { isOwnLineUrl } from './extremeott-pass';
import { savedConfig } from './extremeott-session';

const REST_MS = 5 * 60_000;
const failedAt = new Map<string, number>();

function origin(value: string | undefined): string {
    try {
        return value ? new URL(value).origin : '';
    } catch {
        return '';
    }
}

/** Every address of the paired line, best first. */
export function pairedHosts(): string[] {
    const config = savedConfig();
    const all = [
        config?.appServerHost,
        ...(config?.streamHosts ?? []),
        config?.serverHost,
    ]
        .map(origin)
        .filter(Boolean);
    return [...new Set(all)];
}

/** Pure choice: the first address that is not resting, else the first one. */
export function chooseHost(
    hosts: string[],
    failures: ReadonlyMap<string, number>,
    now: number
): string {
    return (
        hosts.find((host) => now - (failures.get(host) ?? 0) > REST_MS) ??
        hosts[0] ??
        ''
    );
}

export function pairedServerUrl(fallback: string): string {
    return chooseHost(pairedHosts(), failedAt, Date.now()) || fallback;
}

/** An address that could not be reached at all (not a refusal by the Server). */
export function pairedHostFailed(url: string): void {
    const host = origin(url);
    if (host && pairedHosts().includes(host)) failedAt.set(host, Date.now());
}

/** A video address of the paired line, moved to the address in use now. */
export function onCurrentHost(url: string): string {
    const line = savedConfig()?.line;
    if (!isOwnLineUrl(url, line?.username, line?.password)) return url;
    const from = origin(url);
    const to = pairedServerUrl(from);
    return from && to && from !== to ? to + url.slice(from.length) : url;
}
