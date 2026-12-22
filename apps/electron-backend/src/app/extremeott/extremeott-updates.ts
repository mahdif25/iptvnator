/**
 * Updates pushed from the panel: when the device's check-in names a newer
 * Live version (or carries an update command), the app looks at its update
 * feed at once; the download starts by itself and installs on the next
 * start. A mandatory version asks to restart now, once.
 */
import { app, dialog } from 'electron';
import { ELECTRON_BRIDGE_APP_UPDATE_STATUSES } from '@iptvnator/shared/interfaces';
import type { AppUpdateService } from '../services/app-update.service';
import type { ExtremeOttConfig } from './extremeott-session';

const RECHECK_MS = 6 * 60 * 60_000;
let service: AppUpdateService | null = null;
let mandatory = false;
let asked = '';

/** Pure: does the panel's answer call for a look at the update feed? */
export function wantsUpdateCheck(
    config: Pick<ExtremeOttConfig, 'update' | 'commands'>,
    current: string
): boolean {
    const latest = String(config.update?.latest ?? '').trim();
    if (latest && latest !== current.trim()) return true;
    return (config.commands ?? []).some((command) =>
        /update/i.test(String(command?.type ?? ''))
    );
}

async function look(): Promise<void> {
    if (!service) return;
    const status = await service.checkForUpdates().catch(() => null);
    offerRestart(status?.status, status?.latestVersion);
}

function offerRestart(status?: string, version?: string): void {
    if (!service || !mandatory) return;
    if (status !== ELECTRON_BRIDGE_APP_UPDATE_STATUSES.Downloaded) return;
    const key = version ?? 'new';
    if (asked === key) return;
    asked = key;
    void dialog
        .showMessageBox({
            type: 'info',
            buttons: ['Restart now', 'Later'],
            defaultId: 0,
            cancelId: 1,
            message: 'A required update is ready',
            detail: 'ExtremeOTT Simple restarts to finish the update.',
        })
        .then(({ response }) => {
            if (response === 0) service?.installUpdate();
        });
}

export function bindAppUpdates(appUpdateService: AppUpdateService): void {
    service = appUpdateService;
    if (!app.isPackaged) return;
    setInterval(() => void look(), RECHECK_MS).unref();
}

/** Called with every check-in of a paired device. */
export function considerUpdate(config: ExtremeOttConfig): void {
    if (!service || !app.isPackaged) return;
    mandatory = config.update?.mandatory === true;
    const status = service.getStatus();
    if (status.status === ELECTRON_BRIDGE_APP_UPDATE_STATUSES.Downloaded) {
        offerRestart(status.status, status.latestVersion);
        return;
    }
    if (
        status.status === ELECTRON_BRIDGE_APP_UPDATE_STATUSES.Downloading ||
        status.status === ELECTRON_BRIDGE_APP_UPDATE_STATUSES.Checking
    ) {
        return;
    }
    if (wantsUpdateCheck(config, app.getVersion())) void look();
}
