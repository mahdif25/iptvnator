/**
 * Answers the app's Xtream list requests for the paired ExtremeOTT line from
 * the panel's own lists. Detail requests (film/series info, guide, account)
 * still go to the Server with the line's login, at its current address.
 */
import { XtreamCodeActions } from '@iptvnator/shared/interfaces';
import { Kind, catalogue } from './extremeott-catalogue';
import { savedConfig } from './extremeott-session';

const PANEL_ORIGIN = 'https://extremeott.com';
const FILE_TYPE = /^[a-z][a-z0-9]{1,3}$/i;

const LISTS: Partial<Record<string, { kind: Kind; categories: boolean }>> = {
    [XtreamCodeActions.GetLiveCategories]: { kind: 'live', categories: true },
    [XtreamCodeActions.GetVodCategories]: { kind: 'movie', categories: true },
    [XtreamCodeActions.GetSeriesCategories]: { kind: 'series', categories: true },
    [XtreamCodeActions.GetLiveStreams]: { kind: 'live', categories: false },
    [XtreamCodeActions.GetVodStreams]: { kind: 'movie', categories: false },
    [XtreamCodeActions.GetSeries]: { kind: 'series', categories: false },
};

/** True when the request carries the paired line's own login. */
export function isPairedLineRequest(params: Record<string, string>): boolean {
    const line = savedConfig()?.line;
    return (
        !!line?.username &&
        !!line?.password &&
        params?.username?.trim() === line.username &&
        params?.password?.trim() === line.password
    );
}

/** The Server address to use for the paired line right now. */
export function pairedServerUrl(fallback: string): string {
    return savedConfig()?.serverHost || fallback;
}

const icon = (value: string) =>
    value && value.startsWith('/') ? PANEL_ORIGIN + value : value || '';

/** The list for one request, or `undefined` when the Server should answer it. */
export async function answerListRequest(
    params: Record<string, string>
): Promise<unknown[] | undefined> {
    const list = LISTS[params?.action ?? ''];
    if (!list) return undefined;
    const data = await catalogue(list.kind);
    if (list.categories) {
        return data.categories.map(([id, name]) => ({
            category_id: String(id),
            category_name: name,
            parent_id: 0,
        }));
    }
    const wanted = params.category_id ? Number(params.category_id) : null;
    const items = wanted
        ? data.items.filter((item) => item[2] === wanted)
        : data.items;
    return items.map(([id, name, category, num, art, extra, added, genre]) => {
        const shared = {
            num,
            name,
            added: String(added ?? 0),
            category_id: String(category),
            category_ids: [category],
        };
        if (list.kind === 'series') {
            return {
                ...shared,
                series_id: id,
                cover: icon(art),
                plot: '',
                cast: '',
                director: '',
                genre: genre ?? '',
                releaseDate: /^\d{4}$/.test(extra) ? extra : '',
                last_modified: String(added ?? 0),
                rating: '0',
                rating_5based: 0,
                backdrop_path: [],
                youtube_trailer: '',
                episode_run_time: '',
            };
        }
        const stream = {
            ...shared,
            stream_id: id,
            stream_icon: icon(art),
            custom_sid: '',
            direct_source: '',
        };
        return list.kind === 'live'
            ? {
                  ...stream,
                  stream_type: 'live',
                  epg_channel_id: extra || null,
                  tv_archive: 0,
                  tv_archive_duration: 0,
              }
            : {
                  ...stream,
                  stream_type: 'movie',
                  rating: 0,
                  rating_5based: 0,
                  container_extension: FILE_TYPE.test(extra) ? extra : 'mp4',
              };
    });
}
