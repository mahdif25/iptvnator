import { app } from 'electron';
import { getElectronUserDataPath } from '@iptvnator/shared/database';
import { activateSourceServerProfile } from './source-server-config';

activateSourceServerProfile();

const override = getElectronUserDataPath();
const current = override ?? app.getPath('userData');
// ExtremeOTT Simple never adopts an old IPTVnator profile.
const legacy: string | null = null;
if (legacy || override) app.setPath('userData', legacy ?? current);
