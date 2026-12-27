/** Calls to the ExtremeOTT panel for the paired device. */
import { app } from 'electron';
import {
    EXTREMEOTT_API,
    ExtremeOttConfig,
    clearSession,
    deviceToken,
    deviceUid,
    saveConfig,
    setDeviceToken,
} from './extremeott-session';

export class ExtremeOttError extends Error {
    constructor(
        message: string,
        readonly status = 0,
        readonly code = ''
    ) {
        super(message);
    }
}

export function deviceMeta() {
    return {
        deviceUid: deviceUid(),
        platform: 'windows',
        deviceModel: 'Windows PC',
        appVersion: app.getVersion(),
        appVariant: 'simple',
    };
}

async function read(response: Response): Promise<any> {
    const rotated = response.headers.get('X-Rotated-Token');
    if (rotated) setDeviceToken(rotated);
    if (response.status === 304) return null;
    let data: any = null;
    try {
        data = await response.json();
    } catch {
        data = null;
    }
    if (data?.rotatedToken) setDeviceToken(data.rotatedToken);
    if (!response.ok || data?.ok === false) {
        throw new ExtremeOttError(
            data?.error || `Request failed (${response.status})`,
            response.status,
            data?.code || ''
        );
    }
    return data;
}

/** Public call (pairing, login): no device token yet. */
export async function postPublic(path: string, body: unknown): Promise<any> {
    const response = await fetch(EXTREMEOTT_API + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    return read(response);
}

/** Call as the paired device. A 401 means the pairing was removed in the panel. */
export async function getPaired(
    path: string,
    query: Record<string, string | number> = {}
): Promise<any> {
    const token = deviceToken();
    if (!token) throw new ExtremeOttError('This PC is not paired', 401);
    const url = new URL(EXTREMEOTT_API + path);
    for (const [key, value] of Object.entries(query)) {
        url.searchParams.set(key, String(value));
    }
    const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
    });
    try {
        return await read(response);
    } catch (error) {
        if (error instanceof ExtremeOttError && error.status === 401) {
            clearSession();
        }
        throw error;
    }
}

/** Newest device settings (pass, server address, playlist version). */
export async function refreshConfig(): Promise<ExtremeOttConfig> {
    const config = (await getPaired('/config')) as ExtremeOttConfig;
    saveConfig(config);
    return config;
}

/** Explicit paired-device watch request; no line id or command from the renderer. */
export async function watchRequest(action: 'status' | 'continue', interaction?: 'ok' | 'pause_play'): Promise<any> {
    const token = deviceToken();
    if (!token) throw new ExtremeOttError('This PC is not paired', 401);
    return read(await fetch(EXTREMEOTT_API + '/watch', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action, ...(interaction ? { interaction } : {}) }),
    }));
}
