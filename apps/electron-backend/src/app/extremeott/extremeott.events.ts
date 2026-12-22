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
} from './extremeott-api';
import {
    Kind,
    forgetCatalogues,
    otherSources,
} from './extremeott-catalogue';
import { hasCurrentPass, isOwnLineUrl, passUrl } from './extremeott-pass';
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

let pairing: { code: string; deviceSecret: string } | null = null;
let timer: NodeJS.Timeout | null = null;

/** What the renderer needs to list the paired line as a source. */
function account() {
    const config = savedConfig();
    const line = config?.line;
    if (!config || !line?.username || !line?.password || !config.serverHost) {
        return null;
    }
    return {
        serverUrl: config.serverHost,
        username: line.username,
        password: line.password,
        status: line.status ?? '',
        expiresAt: line.expiresAt ?? null,
        maxConnections: line.maxConnections ?? 1,
    };
}

function notify(reason: 'playlist' | 'unpaired' | 'paired'): void {
    for (const window of BrowserWindow.getAllWindows()) {
        window.webContents.send(CHANGED, { reason });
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
    forgetCatalogues();
    schedule();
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
            forgetCatalogues();
            notify('playlist');
        }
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

/** Adds the device pass to every video request of the paired line made by the built-in players. */
function installPassRedirect(): void {
    session.defaultSession.webRequest.onBeforeRequest(
        { urls: ['http://*/*', 'https://*/*'] },
        (details, callback) => {
            const line = savedConfig()?.line;
            if (
                line &&
                isOwnLineUrl(details.url, line.username, line.password) &&
                !hasCurrentPass(details.url)
            ) {
                callback({ redirectURL: passUrl(details.url) });
                return;
            }
            callback({});
        }
    );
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
        forgetCatalogues();
        if (timer) clearInterval(timer);
        timer = null;
        return { ok: true as const };
    });

    ipcMain.handle(
        'EXTREMEOTT_SOURCES',
        async (_event, kind: Kind, id: number) => {
            try {
                if (!deviceToken()) return [];
                return await otherSources(kind, Number(id));
            } catch {
                return [];
            }
        }
    );

    ipcMain.handle('EXTREMEOTT_CHECK', () => check());

    installPassRedirect();
    if (deviceToken()) {
        schedule();
        void check();
    }
}
