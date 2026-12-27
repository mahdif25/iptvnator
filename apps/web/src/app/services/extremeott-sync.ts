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

    let watchDialog: HTMLDialogElement | null = null;
    bridge.onChanged(({ reason }) => {
        if (reason === 'watch_paused' && !watchDialog) {
            // Only deliberate button input requests a grant. Automatic config polling never does.
            const dialog = document.createElement('dialog'); watchDialog = dialog;
            const title = document.createElement('h2'); title.textContent = 'Still watching?';
            const message = document.createElement('p'); message.textContent = 'Playback paused after a long period without activity. Press Continue, then Play, or select another channel or title.';
            const resume = document.createElement('button'); resume.textContent = 'Continue';
            const change = document.createElement('button'); change.textContent = 'Choose another channel';
            const close = () => { dialog.close(); dialog.remove(); watchDialog = null; };
            resume.onclick = async () => { resume.disabled = true; const result = await bridge.watchContinue();
                if (result.ok && result.result?.continued) { close(); for (const video of document.querySelectorAll('video')) { video.load(); void video.play().catch(() => undefined); } }
                else { message.textContent = 'Choose another channel or title to continue.'; resume.disabled = false; }
            };
            change.onclick = close; dialog.oncancel = close;
            dialog.append(title, message, resume, change); document.body.append(dialog); dialog.showModal(); resume.focus();
            return;
        }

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
