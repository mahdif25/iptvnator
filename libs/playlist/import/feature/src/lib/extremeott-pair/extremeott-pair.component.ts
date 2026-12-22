import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    inject,
    output,
    signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { Store } from '@ngrx/store';
import { PlaylistActions, selectAllPlaylistsMeta } from '@iptvnator/m3u-state';
import {
    EXTREMEOTT_SOURCE_TITLE,
    ExtremeOttAccount,
    extremeOttBridge,
    isExtremeOttSource,
} from '@iptvnator/services';
import {
    createRandomId,
    Playlist,
    XTREAM_CONTENT_TYPES,
} from '@iptvnator/shared/interfaces';

const POLL_MS = 1000;

/**
 * Pairs this PC with an ExtremeOTT line: a code to enter on the activation
 * page, or the line's user name and password. Once paired, the line is added
 * as a source by itself.
 */
@Component({
    selector: 'app-extremeott-pair',
    imports: [FormsModule, MatButtonModule],
    changeDetection: ChangeDetectionStrategy.OnPush,
    templateUrl: './extremeott-pair.component.html',
    styleUrl: './extremeott-pair.component.scss',
})
export class ExtremeOttPairComponent {
    readonly paired = output<void>();

    private readonly store = inject(Store);
    private readonly bridge = extremeOttBridge();
    private readonly playlists = this.store.selectSignal(selectAllPlaylistsMeta);
    private timer: ReturnType<typeof setInterval> | null = null;

    readonly available = !!this.bridge;
    readonly account = signal<ExtremeOttAccount | null>(null);
    readonly code = signal('');
    readonly verifyUrl = signal('');
    readonly error = signal('');
    readonly busy = signal(false);
    readonly useLogin = signal(false);
    username = '';
    password = '';

    constructor() {
        inject(DestroyRef).onDestroy(() => this.stopPolling());
        void this.start();
    }

    private async start(): Promise<void> {
        if (!this.bridge) return;
        const { account } = await this.bridge.status();
        if (account) {
            // Already paired: make sure the line is listed as a source.
            this.finish(account);
            return;
        }
        await this.newCode();
    }

    async newCode(): Promise<void> {
        if (!this.bridge) return;
        this.error.set('');
        this.stopPolling();
        const started = await this.bridge.pairStart();
        if (started.ok === false) {
            this.error.set(started.error);
            return;
        }
        this.code.set(started.code);
        this.verifyUrl.set(started.verifyUrl);
        this.timer = setInterval(() => void this.poll(), POLL_MS);
    }

    private async poll(): Promise<void> {
        if (!this.bridge || this.busy()) return;
        const result = await this.bridge.pairPoll();
        if (result.ok === false) {
            this.stopPolling();
            this.code.set('');
            this.error.set(result.error);
        } else if (result.status === 'expired') {
            await this.newCode();
        } else if (result.status === 'paired') {
            this.finish(result.account);
        }
    }

    async login(): Promise<void> {
        if (!this.bridge || this.busy()) return;
        this.busy.set(true);
        this.error.set('');
        const result = await this.bridge.login(this.username, this.password);
        this.busy.set(false);
        if (result.ok === false) {
            this.error.set(result.error);
            return;
        }
        this.finish(result.account);
    }

    /** Unpairs this PC. The saved source stays until it is removed in Sources. */
    async unpair(): Promise<void> {
        if (!this.bridge) return;
        await this.bridge.unpair();
        this.account.set(null);
        await this.newCode();
    }

    private finish(account: ExtremeOttAccount | null): void {
        this.stopPolling();
        if (!account) {
            this.error.set('Paired, but the line has no provider yet.');
            return;
        }
        this.account.set(account);
        const exists = this.playlists().some((source) =>
            isExtremeOttSource(source, account)
        );
        if (!exists) {
            this.store.dispatch(
                PlaylistActions.addPlaylist({
                    playlist: {
                        _id: createRandomId(),
                        title: EXTREMEOTT_SOURCE_TITLE,
                        serverUrl: account.serverUrl,
                        username: account.username,
                        password: account.password,
                        importDate: new Date().toISOString(),
                        autoRefresh: true,
                        xtreamContentTypes: [...XTREAM_CONTENT_TYPES],
                    } as Playlist,
                })
            );
        }
        this.paired.emit();
    }

    private stopPolling(): void {
        if (this.timer) clearInterval(this.timer);
        this.timer = null;
    }
}
