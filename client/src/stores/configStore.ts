import { create } from 'zustand';
import { api } from '../lib/api';
import { sanitizeDownloadUrl } from '../utils/url';
import { UpdateStorage } from '../services/updater/updateStorage';

interface ConfigState {
  wsUrl: string | null;
  mlApiUrl: string | null;
  googleClientId: string | null;
  appDownloadLink: string | null;
  latestVersion: string | null;
  minSupportedVersion: string | null;
  fetchConfig: () => Promise<void>;
}

let fetchPromise: Promise<void> | null = null;

export const useConfigStore = create<ConfigState>((set, get) => ({
  wsUrl: null,
  mlApiUrl: null,
  googleClientId: null,
  appDownloadLink: null,
  latestVersion: null,
  minSupportedVersion: null,
  fetchConfig: async () => {
    if (get().appDownloadLink && get().minSupportedVersion) return;
    if (fetchPromise) return fetchPromise;

    fetchPromise = (async () => {
      try {
        const { data } = await api.get('/system/config', { timeout: 6000 });
        const cleanDownload = sanitizeDownloadUrl(data.appDownloadLink);
        const latestVer = data.latestVersion ? String(data.latestVersion).replace(/^v/i, '') : null;
        const minSupportedVer = data.minSupportedVersion
          ? String(data.minSupportedVersion).replace(/^v/i, '')
          : null;
        set({
          wsUrl: data.wsUrl,
          mlApiUrl: data.mlApiUrl,
          googleClientId: data.googleClientId,
          appDownloadLink: cleanDownload,
          latestVersion: latestVer,
          minSupportedVersion: minSupportedVer,
        });
        if (minSupportedVer && latestVer) {
          const existing = UpdateStorage.getVersionPolicySync();
          const sameLatest = existing?.latestVersion === latestVer;
          await UpdateStorage.saveVersionPolicy({
            minSupportedVersion: minSupportedVer,
            latestVersion: latestVer,
            tag: `v${latestVer}`,
            releaseTitle: sameLatest ? existing?.releaseTitle : undefined,
            changelogMarkdown: sameLatest ? existing?.changelogMarkdown : undefined,
            apkUrl: (sameLatest && existing?.apkUrl) || cleanDownload,
            apkSizeMb: sameLatest ? existing?.apkSizeMb : undefined,
            expectedSha256: sameLatest ? existing?.expectedSha256 : undefined,
            updatedAt: Date.now(),
          });
        }
      } catch (err) {
        console.warn("[ConfigStore] Using fallback config due to network timeout/unreachable backend");
      } finally {
        fetchPromise = null;
      }
    })();

    return fetchPromise;
  }
}));
