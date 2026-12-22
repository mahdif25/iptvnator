import {
    ChangeDetectionStrategy,
    Component,
    DestroyRef,
    effect,
    inject,
    input,
    output,
    signal,
} from '@angular/core';
import { extremeOttBridge, ExtremeOttSource } from '@iptvnator/services';

/**
 * "Other sources" of a merged ExtremeOTT channel: a small row over the
 * player. Picking one, or the app moving on after a source failed, asks the
 * host to reopen the channel; the main process sends it to that source.
 */
@Component({
    selector: 'app-extremeott-live-sources',
    changeDetection: ChangeDetectionStrategy.OnPush,
    template: `
        @if (sources().length > 1) {
            <div
                class="eos"
                role="group"
                aria-label="Other sources of this channel"
            >
                <span class="eos__label">Other sources</span>
                @for (source of sources(); track source.id) {
                    <button
                        type="button"
                        class="eos__chip"
                        [class.eos__chip--active]="source.id === current()"
                        [attr.aria-pressed]="source.id === current()"
                        (click)="pick(source.id)"
                    >
                        {{ source.label }}
                    </button>
                }
            </div>
        }
    `,
    styles: `
        :host {
            position: absolute;
            inset-inline-start: 12px;
            top: 12px;
            z-index: 5;
            pointer-events: none;
        }
        .eos {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 6px;
            max-width: 70vw;
            padding: 6px 8px;
            border-radius: 10px;
            background: rgba(14, 14, 14, 0.72);
            pointer-events: auto;
            opacity: 0.35;
            transition: opacity 120ms ease;
        }
        .eos:hover,
        .eos:focus-within {
            opacity: 1;
        }
        .eos__label {
            color: #a8a29e;
            font-size: 11px;
            letter-spacing: 0.04em;
            text-transform: uppercase;
        }
        .eos__chip {
            padding: 3px 9px;
            border: 1px solid rgba(255, 255, 255, 0.18);
            border-radius: 999px;
            background: transparent;
            color: #f5f5f4;
            font: inherit;
            font-size: 12px;
            cursor: pointer;
        }
        .eos__chip:focus-visible {
            outline: 2px solid #fbbf24;
            outline-offset: 1px;
        }
        .eos__chip--active {
            border-color: #f59e0b;
            background: #f59e0b;
            color: #1a1205;
            font-weight: 600;
        }
    `,
})
export class ExtremeOttLiveSourcesComponent {
    /** The playing channel's id as the list shows it. */
    readonly streamId = input<number | null>(null);
    /** The channel must be reopened: another source was chosen. */
    readonly reopen = output<void>();

    private readonly bridge = extremeOttBridge();
    private head: number | null = null;
    readonly sources = signal<ExtremeOttSource[]>([]);
    readonly current = signal<number | null>(null);

    constructor() {
        effect(() => void this.load(this.streamId()));
        const stop = this.bridge?.onChanged((change) => {
            if (change.reason !== 'source' || change.id !== this.head) return;
            void this.load(this.streamId()).then(() => this.reopen.emit());
        });
        inject(DestroyRef).onDestroy(() => stop?.());
    }

    private async load(id: number | null): Promise<void> {
        const found =
            this.bridge && id ? await this.bridge.liveSources(id) : null;
        if (id !== this.streamId()) return;
        this.head = found?.head ?? null;
        this.sources.set(found?.sources ?? []);
        this.current.set(found?.current ?? null);
    }

    async pick(id: number): Promise<void> {
        if (!this.bridge || this.head == null || id === this.current()) return;
        if (await this.bridge.pickLiveSource(this.head, id)) {
            this.current.set(id);
            this.reopen.emit();
        }
    }
}
