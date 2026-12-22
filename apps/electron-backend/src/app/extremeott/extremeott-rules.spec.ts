jest.mock('./extremeott-session', () => ({ savedConfig: () => null }));
jest.mock('./extremeott-api', () => ({ getPaired: jest.fn() }));
jest.mock('electron', () => ({ app: { isPackaged: false, getVersion: () => '0.1.1' }, dialog: {} }));

import { chooseHost } from './extremeott-hosts';
import { mergeCategories, mergeChannels } from './extremeott-layout';
import { groupLiveByName, parseLiveName } from './extremeott-match';
import { wantsUpdateCheck } from './extremeott-updates';

describe('fast address', () => {
    const hosts = ['https://app.4kextreme.com', 'https://play.4kextreme.com'];
    it('uses the fast address first', () => {
        expect(chooseHost(hosts, new Map(), 1_000_000)).toBe(hosts[0]);
    });
    it('moves to the classic address while the fast one rests, then returns', () => {
        const failed = new Map([[hosts[0], 1_000_000]]);
        expect(chooseHost(hosts, failed, 1_000_000 + 60_000)).toBe(hosts[1]);
        expect(chooseHost(hosts, failed, 1_000_000 + 6 * 60_000)).toBe(hosts[0]);
    });
    it('keeps the first address when every address failed', () => {
        const failed = new Map(hosts.map((host) => [host, 1_000_000]));
        expect(chooseHost(hosts, failed, 1_000_001)).toBe(hosts[0]);
    });
});

describe('live channel matching', () => {
    it('reads tag, name and quality', () => {
        expect(parseLiveName('AR - beIN Sports 1 FHD')).toEqual({ tag: 'AR', key: 'bein sports 1', quality: 'FHD' });
        expect(parseLiveName('beIN Sports 1 4K')).toEqual({ tag: '', key: 'bein sports 1', quality: '4K' });
    });
    it('groups the same channel in several qualities, inside one category and tag', () => {
        const groups = groupLiveByName([
            { id: 1, name: 'AR - beIN Sports 1 HD', category: 5 },
            { id: 2, name: 'AR - beIN Sports 1 FHD', category: 5 },
            { id: 3, name: 'AR - beIN Sports 2 HD', category: 5 },
            { id: 4, name: 'FR - beIN Sports 1 HD', category: 5 },
            { id: 5, name: 'AR - beIN Sports 1 HD', category: 9 },
        ]);
        expect(groups).toEqual([[{ id: 1, label: 'HD' }, { id: 2, label: 'FHD' }]]);
    });
    it('never groups a shelf of many same-named channels or a name of quality words only', () => {
        const shelf = Array.from({ length: 7 }, (_, i) => ({ id: i + 1, name: 'EVENT', category: 1 }));
        expect(groupLiveByName(shelf)).toEqual([]);
        expect(groupLiveByName([{ id: 1, name: 'HD', category: 1 }, { id: 2, name: 'FHD', category: 1 }])).toEqual([]);
    });
});

describe('channels merged in the panel', () => {
    const rows = [
        { stream_id: 10, name: 'A HD', category_id: '1' },
        { stream_id: 11, name: 'A FHD', category_id: '1' },
        { stream_id: 12, name: 'B', category_id: '2' },
    ];
    const wire = {
        categories: [[900, 'Sports', [1, 2]]] as [number, string, number[]][],
        groups: [['Channel A', 1, [[10, 'HD'], [11, 'FHD'], [99, 'Gone']]]] as [string, number, [number, string][]][],
    };
    it('shows one channel per group and keeps the copies as sources', () => {
        const out = mergeChannels(rows, wire);
        expect(out.rows.map((row) => [row['stream_id'], row['name'], row['category_id']])).toEqual([
            [10, 'Channel A', '900'],
            [12, 'B', '900'],
        ]);
        expect(out.groups).toEqual([[{ id: 10, label: 'HD' }, { id: 11, label: 'FHD' }]]);
    });
    it('lists merged categories first and drops the ones merged away', () => {
        const cats = [{ category_id: '1', category_name: 'x' }, { category_id: '3', category_name: 'News' }];
        expect(mergeCategories(cats, wire).map((c) => c['category_id'])).toEqual(['900', '3']);
    });
});

describe('updates pushed from the panel', () => {
    it('checks when the panel names another version or sends an update command', () => {
        expect(wantsUpdateCheck({ update: { latest: '0.1.2' } }, '0.1.1')).toBe(true);
        expect(wantsUpdateCheck({ update: null, commands: [{ type: 'update_app' }] }, '0.1.1')).toBe(true);
    });
    it('stays quiet when the app is on the Live version', () => {
        expect(wantsUpdateCheck({ update: null, commands: [{ type: 'reload_playlist' }] }, '0.1.1')).toBe(false);
        expect(wantsUpdateCheck({ update: { latest: '0.1.1' } }, '0.1.1')).toBe(false);
    });
});
