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
    streamHosts?: string[];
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

const directory = getElectronConfigDirectory();
const conf = new Conf<SessionStore>({
    name: 'extremeott-account',
    ...(directory ? { dir: directory } : {}),
});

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
