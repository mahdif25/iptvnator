/**
 * The paired ExtremeOTT line's Xtream requests. Everything is answered by
 * the Server itself, like any Xtream source — categories first, then the
 * category that is opened — at the fast address for our own apps. The app
 * only adds its own channel groups to the live lists.
 */
import { savedConfig } from './extremeott-session';

export { pairedHostFailed, pairedServerUrl } from './extremeott-hosts';
export { listParams, shapeList } from './extremeott-layout';

/** True when the request carries the paired line's own login. */
export function isPairedLineRequest(params: Record<string, string>): boolean {
    const line = savedConfig()?.line;
    return (
        !!line?.username &&
        !!line?.password &&
        params?.username?.trim() === line.username &&
        params?.password?.trim() === line.password
    );
}
