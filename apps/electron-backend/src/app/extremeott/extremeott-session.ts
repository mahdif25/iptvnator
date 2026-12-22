/**
 * ExtremeOTT account: the paired device's identity and its last settings.
 * Lives in the main process only; the renderer never sees the device token.
 */
import { randomUUID } from 'node:crypto';
import { safeStorage } from 'electron';
import { Conf } from 'electron-conf/main';
import { getElectronConfigDirectory } from '@iptvnator/shared/database';

export const EXTREMEOTT_API = 'https://extremeott.com/api/public/tv';

/** The part of the panel's device settings this app uses. */
export interface ExtremeOttConfig {
    deviceId?: string;
    devicePass?: string;
    devicePassParam?: string;
    serverHost?: string;
    /** The fast address for our own apps; tried before the classic one. */
    appServerHost?: string;
    streamHosts?: string[];
    /** The Live version in the panel's Updates, when it is newer than this app. */
    update?: { latest?: string; mandatory?: boolean } | null;
    playlistVersion?: number;
    pollIntervalS?: number;
    line?: {
        username?: string;
        password?: string;
        status?: string;
        expiresAt?: string | null;
        maxConnections?: number;
    };
    commands?: { type?: string }[];
}

type SessionStore = {
    deviceUid: string;
    token: string;
    config: ExtremeOttConfig;
};

let store: Conf<SessionStore> | null = null;
/** Opened on first use: a module that only imports this file needs no Electron app yet. */
const conf = {
    open(): Conf<SessionStore> {
        if (!store) {
            const directory = getElectronConfigDirectory();
            store = new Conf<SessionStore>({
                name: 'extremeott-account',
                ...(directory ? { dir: directory } : {}),
            });
        }
        return store;
    },
    get<K extends keyof SessionStore>(key: K): SessionStore[K] | undefined {
        try {
            return this.open().get(key) as SessionStore[K] | undefined;
        } catch {
            // A store that cannot be opened means "not paired".
            return undefined;
        }
    },
    set<K extends keyof SessionStore>(key: K, value: SessionStore[K]): void {
        this.open().set(key, value);
    },
    delete(key: keyof SessionStore): void {
        this.open().delete(key);
    },
};

function seal(value: string): string {
    try {
        if (safeStorage.isEncryptionAvailable()) {
            return 'enc:' + safeStorage.encryptString(value).toString('base64');
        }
    } catch {
        // Fall through to the plain value: pairing must still work.
    }
    return 'raw:' + value;
}

function unseal(value: string | undefined): string {
    if (!value) return '';
    try {
        if (value.startsWith('enc:')) {
            return safeStorage.decryptString(
                Buffer.from(value.slice(4), 'base64')
            );
        }
    } catch {
        return '';
    }
    return value.startsWith('raw:') ? value.slice(4) : '';
}

/** Stable id of this installation; the panel locks the line to it. */
export function deviceUid(): string {
    let uid = conf.get('deviceUid');
    if (!uid) {
        uid = 'simple-' + randomUUID();
        conf.set('deviceUid', uid);
    }
    return uid;
}

export function deviceToken(): string {
    return unseal(conf.get('token'));
}

export function setDeviceToken(token: string): void {
    conf.set('token', seal(token));
}

export function savedConfig(): ExtremeOttConfig | null {
    return deviceToken() ? (conf.get('config') ?? null) : null;
}

export function saveConfig(config: ExtremeOttConfig): void {
    conf.set('config', {
        deviceId: config.deviceId,
        devicePass: config.devicePass,
        devicePassParam: config.devicePassParam,
        serverHost: config.serverHost,
        appServerHost: config.appServerHost,
        streamHosts: config.streamHosts,
        playlistVersion: config.playlistVersion,
        pollIntervalS: config.pollIntervalS,
        line: config.line,
    });
}

export function clearSession(): void {
    conf.delete('token');
    conf.delete('config');
}
