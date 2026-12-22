/**
 * Device lock: the panel's signed pass says which paired device is playing.
 * It is added to every video address of the paired line, recognised by the
 * line's own login in the address and never by the server name, so it works
 * in every player and survives an address change.
 */
import { savedConfig } from './extremeott-session';

const LINE_URL =
    /^https?:\/\/[^/?#]+\/(?:(?:live|movie|series|timeshift)\/)?([^/?#]+)\/([^/?#]+)\/[^?#]+/i;

function decode(value: string): string {
    try {
        return decodeURIComponent(value);
    } catch {
        return value;
    }
}

export function isOwnLineUrl(
    url: string,
    username?: string,
    password?: string
): boolean {
    if (!username || !password) return false;
    const match = LINE_URL.exec(String(url ?? ''));
    return (
        !!match &&
        decode(match[1]) === String(username) &&
        decode(match[2]) === String(password)
    );
}

export function withPass(url: string, pass: string, name = 'dp'): string {
    const param = name.replace(/[^A-Za-z0-9_]/g, '') || 'dp';
    let base = String(url ?? '');
    let hash = '';
    const at = base.indexOf('#');
    if (at >= 0) {
        hash = base.slice(at);
        base = base.slice(0, at);
    }
    base = base
        .replace(new RegExp(`([?&])${param}=[^&]*&?`, 'g'), '$1')
        .replace(/[?&]$/, '');
    return `${base}${base.includes('?') ? '&' : '?'}${param}=${encodeURIComponent(pass)}${hash}`;
}

/** The address with the current pass, or unchanged when it is not a video of the paired line. */
export function passUrl(url: string): string {
    const config = savedConfig();
    const pass = config?.devicePass;
    if (!pass) return url;
    if (!isOwnLineUrl(url, config.line?.username, config.line?.password)) {
        return url;
    }
    return withPass(url, pass, config.devicePassParam);
}

/** True when the address already carries the current pass. */
export function hasCurrentPass(url: string): boolean {
    return passUrl(url) === url;
}
