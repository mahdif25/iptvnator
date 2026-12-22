import type { Injector } from '@angular/core';
import { selectAllPlaylistsMeta } from '@iptvnator/m3u-state';
import { extremeOttBridge, isExtremeOttSource } from '@iptvnator/services';
import {
    WORKSPACE_SHELL_ACTIONS,
} from '@iptvnator/workspace/shell/util';
import { Store } from '@ngrx/store';

/**
 * ExtremeOTT account on the desktop: the first start opens on pairing, and
 * a change of the paired line's playlist in the panel reloads its channels
 * without touching what is playing.
 */
export async function startExtremeOttSync(injector: Injector): Promise<void> {
    const bridge = extremeOttBridge();
    if (!bridge) return;
    const store = injector.get(Store);
    const sources = store.selectSignal(selectAllPlaylistsMeta);

    const { account } = await bridge.status();
    const listed = sources().some((source) =>
        isExtremeOttSource(source, account)
    );
    // First start, or a paired PC whose saved sources do not list the line.
    if ((!account && sources().length === 0) || (account && !listed)) {
        injector.get(WORKSPACE_SHELL_ACTIONS).openAddPlaylistDialog('extremeott');
    }

    bridge.onChanged(({ reason }) => {
        if (reason !== 'playlist') return;
        void (async () => {
            const current = (await bridge.status()).account;
            const paired = sources().filter((source) =>
                isExtremeOttSource(source, current)
            );
            if (!paired.length) return;
            const { refreshXtreamPlaylistsOnStartup } = await import(
                './xtream-startup-refresh'
            );
            await refreshXtreamPlaylistsOnStartup(injector, paired);
        })();
    });
}
