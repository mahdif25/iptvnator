import type { AppUpdateChannel } from '@iptvnator/shared/interfaces';

/** ExtremeOTT Simple: updates come only from the ExtremeOTT Updates page. */
export const EXTREMEOTT_UPDATE_FEED = 'https://extremeott.com/tv/simple-feed';

interface AppUpdateGitHubFeedOptions {
    provider: 'generic';
    url: string;
}

/**
 * The slice of electron-updater's `AppUpdater` the channel switch touches.
 * Kept structural so the service spec can drive it with a fake.
 */
export interface AppUpdateFeedTarget {
    allowPrerelease: boolean;
    allowDowngrade: boolean;
    channel: string | null;
    setFeedURL(options: AppUpdateGitHubFeedOptions): void;
}

/**
 * Points electron-updater at the repository behind `channel` right before a
 * check. Applied on every check rather than once, because the channel can
 * change while the app runs.
 *
 * Two electron-updater quirks decide the shape of this function:
 *
 * - The `channel` setter throws once a string channel is replaced by `null`,
 *   so stable is written as the explicit `latest` (the default channel
 *   file name) instead of being cleared.
 * - Assigning `channel` silently flips `allowDowngrade` to `true`, and the
 *   constructor turns `allowPrerelease` on for any prerelease build. Both
 *   are reset afterwards: a nightly build on the stable channel must wait
 *   for the next stable release rather than downgrade onto one that may
 *   not understand its database schema.
 */
export function applyAppUpdateChannel(
    updater: AppUpdateFeedTarget,
    channel: AppUpdateChannel
): void {
    // One feed whatever the saved channel says: the version set Live in the
    // panel. Never the IPTVnator releases this app is based on.
    void channel;
    updater.setFeedURL({ provider: 'generic', url: EXTREMEOTT_UPDATE_FEED });
    updater.allowPrerelease = false;
    updater.channel = 'latest';
    updater.allowDowngrade = false;
}
