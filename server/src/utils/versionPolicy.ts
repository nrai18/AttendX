export const MAX_ALLOWED_RELEASE_LAG = 2;

export function normalizeSemver(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = String(raw).replace(/^v/i, "").trim().split("-")[0];
  if (!/^\d+\.\d+\.\d+$/.test(cleaned)) return null;
  return cleaned;
}

export function compareSemver(a: string, b: string): number {
  const pa = a.split(".").map((n) => parseInt(n, 10) || 0);
  const pb = b.split(".").map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

/**
 * Computes the minimum supported native app version allowing at most
 * `MAX_ALLOWED_RELEASE_LAG - 1` releases behind `latestVersion`.
 * Example: if `4.5.3` and `4.5.4` are published, `minSupportedVersion` is `4.5.3`,
 * so `4.5.2` (2 versions behind) is blocked with HTTP 426.
 */
export function computeMinSupportedVersion(
  changelogVersions: string[],
  latestVersion: string,
): string {
  const envOverride = normalizeSemver(process.env.MIN_SUPPORTED_VERSION);
  if (envOverride) return envOverride;

  const normalizedList = changelogVersions
    .map((v) => normalizeSemver(v))
    .filter((v): v is string => Boolean(v));
  const targetIdx = Math.max(0, MAX_ALLOWED_RELEASE_LAG - 1);
  if (normalizedList[targetIdx]) {
    return normalizedList[targetIdx];
  }
  return normalizeSemver(latestVersion) || "4.5.0";
}

export function isVersionBlocked(
  clientVersionRaw: string | null | undefined,
  minSupportedVersion: string,
): boolean {
  const clientVer = normalizeSemver(clientVersionRaw);
  const minVer = normalizeSemver(minSupportedVersion);
  if (!clientVer || !minVer) return false;
  return compareSemver(clientVer, minVer) < 0;
}
