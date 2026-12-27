/**
 * ExtremeOTT account in the main process: pairing, the saved device pass,
 * silent playlist updates and the "Other sources" lookup.
 */
import { BrowserWindow, ipcMain, session } from 'electron';
import { createLogger } from '@iptvnator/shared/logging';
import {
    ExtremeOttError,
    deviceMeta,
    postPublic,
    refreshConfig,
    watchRequest,
} from './extremeott-api';
import { onCurrentHost, pairedHostFailed, pairedHosts } from './extremeott-hosts';
import { ensureLiveGroups, forgetLayout, layout } from './extremeott-layout';
import { considerUpdate } from './extremeott-updates';
import {
    liveSourceFailed,
    liveSourceUrl,
    liveSources,
    pickLiveSource,
} from './extremeott-live-sources';
import { isOwnLineUrl, passUrl } from './extremeott-pass';
import {
    ExtremeOttConfig,
    clearSession,
    deviceToken,
    saveConfig,
    savedConfig,
    setDeviceToken,
} from './extremeott-session';

const logger = createLogger('ExtremeOtt');
const CHANGED = 'EXTREMEOTT_CHANGED';
/** The address itself is down (never a cancelled request or a refusal by the Server). */
const UNREACHABLE =
    /ERR_(CONNECTION_(REFUSED|TIMED_OUT|RESET|CLOSED)|NAME_NOT_RESOLVED|ADDRESS_UNREACHABLE|TIMED_OUT|SSL_PROTOCOL_ERROR|CERT_)/;

let pairing: { code: string; deviceSecret: string } | null = null;
let timer: NodeJS.Timeout | null = null;

/** What the renderer needs to list the paired line as a source. */
function account() {
    const config = savedConfig();
    const line = config?.line;
    const serverUrl = pairedHosts()[0];
    if (!config || !line?.username || !line?.password || !serverUrl) {
        return null;
    }
    return {
        serverUrl,
        username: line.username,
        password: line.password,
        status: line.status ?? '',
        expiresAt: line.expiresAt ?? null,
        maxConnections: line.maxConnections ?? 1,
    };
}

function notify(
    reason: 'playlist' | 'unpaired' | 'paired' | 'source' | 'watch_paused' | 'watch_continue',
    id?: number
): void {
    for (const window of BrowserWindow.getAllWindows()) {
        window.webContents.send(CHANGED, { reason, id });
    }
}

function fail(error: unknown) {
    const known = error instanceof ExtremeOttError;
    return {
        ok: false as const,
        error: known ? error.message : 'Could not reach ExtremeOTT. Check your internet connection.',
        code: known ? error.code : '',
    };
}

function accept(token: string, config: ExtremeOttConfig) {
    setDeviceToken(token);
    saveConfig(config);
    forgetLayout();
    schedule();
    considerUpdate(config);
    notify('paired');
    return { ok: true as const, status: 'paired' as const, account: account() };
}

/** One check of the panel: new pass, new address, playlist changed, pairing removed. */
async function check(): Promise<void> {
    if (!deviceToken()) return;
    const before = savedConfig()?.playlistVersion;
    try {
        const config = await refreshConfig();
        const reload = (config.commands ?? []).some(
            (command) => command?.type === 'reload_playlist'
        );
        if (reload || (before != null && config.playlistVersion !== before)) {
            forgetLayout();
            notify('playlist');
        }
        considerUpdate(config);
        try { const watch = await watchRequest('status'); if (watch?.result?.blocked) notify('watch_paused'); } catch { /* old panel keeps normal playback */ }
    } catch (error) {
        if (error instanceof ExtremeOttError && error.status === 401) {
            notify('unpaired');
        } else {
            logger.warn('ExtremeOTT check failed');
        }
    }
}

function schedule(): void {
    if (timer) clearInterval(timer);
    const seconds = Math.max(30, savedConfig()?.pollIntervalS ?? 60);
    timer = setInterval(() => void check(), seconds * 1000);
}

/** The address a player should really open: the address in use now, the chosen source of the channel, the device pass. */
export function routeUrl(url: string): string {
    return passUrl(liveSourceUrl(onCurrentHost(url)));
}

/**
 * Built-in players: every video request of the paired line is sent to the
 * chosen source with the device pass, and a source that answers "not here"
 * moves the channel to its next source.
 */
function installPlaybackRouting(): void {
    const filter = { urls: ['http://*/*', 'https://*/*'] };
    session.defaultSession.webRequest.onBeforeRequest(
        filter,
        (details, callback) => {
            const line = savedConfig()?.line;
            if (
                line &&
                isOwnLineUrl(details.url, line.username, line.password)
            ) {
                const target = routeUrl(details.url);
                if (target !== details.url) {
                    callback({ redirectURL: target });
                    return;
                }
            }
            callback({});
        }
    );
    session.defaultSession.webRequest.onCompleted(filter, (details) => {
        const moved = liveSourceFailed(details.url, details.statusCode);
        if (moved != null) notify('source', moved);
    });
    session.defaultSession.webRequest.onErrorOccurred(filter, (details) => {
        if (!UNREACHABLE.test(details.error)) return;
        const line = savedConfig()?.line;
        if (isOwnLineUrl(details.url, line?.username, line?.password)) {
            pairedHostFailed(details.url);
        }
    });
}

export function bootstrapExtremeOttEvents(): void {
    ipcMain.handle('EXTREMEOTT_STATUS', () => ({ account: account() }));

    ipcMain.handle('EXTREMEOTT_PAIR_START', async () => {
        try {
            const data = await postPublic('/pair/start', deviceMeta());
            pairing = { code: data.code, deviceSecret: data.deviceSecret };
            return {
                ok: true as const,
                code: data.code as string,
                verifyUrl: data.verifyUrl as string,
                qrUrl: data.qrUrl as string,
                expiresInS: Number(data.expiresInS ?? 600),
            };
        } catch (error) {
            return fail(error);
        }
    });

    ipcMain.handle('EXTREMEOTT_PAIR_POLL', async () => {
        if (!pairing) return { ok: true as const, status: 'expired' as const };
        try {
            const data = await postPublic('/pair/poll', pairing);
            if (data.status !== 'paired') {
                if (data.status === 'expired') pairing = null;
                return { ok: true as const, status: data.status as 'pending' | 'expired' };
            }
            pairing = null;
            return accept(data.deviceToken, data.config);
        } catch (error) {
            pairing = null;
            return fail(error);
        }
    });

    ipcMain.handle(
        'EXTREMEOTT_LOGIN',
        async (_event, username: string, password: string) => {
            try {
                const data = await postPublic('/login', {
                    username: String(username ?? '').trim(),
                    password: String(password ?? '').trim(),
                    ...deviceMeta(),
                });
                return accept(data.deviceToken, data.config);
            } catch (error) {
                return fail(error);
            }
        }
    );

    ipcMain.handle('EXTREMEOTT_UNPAIR', () => {
        clearSession();
        forgetLayout();
        if (timer) clearInterval(timer);
        timer = null;
        return { ok: true as const };
    });

    // Films are matched by the app's own multi-source search; kept so an
    // older window never fails on a missing channel.
    ipcMain.handle('EXTREMEOTT_SOURCES', () => []);

    ipcMain.handle('EXTREMEOTT_CHECK', () => check());
    ipcMain.handle('EXTREMEOTT_WATCH_STATUS', async () => { try { return await watchRequest('status'); } catch (error) { return fail(error); } });
    ipcMain.handle('EXTREMEOTT_WATCH_CONTINUE', async () => {
        try { const result = await watchRequest('continue', 'ok'); if (result?.result?.continued) notify('watch_continue'); return result; }
        catch (error) { return fail(error); }
    });

    ipcMain.handle('EXTREMEOTT_LIVE_SOURCES', async (_event, id: number) => {
        if (!deviceToken()) return null;
        // After a restart the app shows its saved list: build the groups once.
        await ensureLiveGroups();
        return liveSources(id);
    });

    ipcMain.handle(
        'EXTREMEOTT_LIVE_PICK',
        (_event, head: number, id: number) => pickLiveSource(head, id)
    );

    installPlaybackRouting();
    if (deviceToken()) {
        schedule();
        void check();
        void layout();
    }
}
