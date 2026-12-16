import { version } from "../../package.json";

export const APP_VERSION = version;
export const REPOSITORY_URL = "https://github.com/nekowawolf/neoum";

export interface UpdateStatus {
  latestVersion: string;
  updateAvailable: boolean;
  checkedAt: string;
}

/* Stable releases use numeric SemVer ordering, not string comparison.
   A stable release also supersedes a prerelease with the same core version. */
const VERSION_PATTERN = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+[0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*)?$/;

export function isNewerStableVersion(latest: string, installed: string): boolean {
  const candidate = VERSION_PATTERN.exec(latest);
  const current = VERSION_PATTERN.exec(installed);
  if (!candidate || !current || candidate[4]) throw new Error("Invalid stable release version.");

  for (let index = 1; index <= 3; index += 1) {
    const difference = BigInt(candidate[index]) - BigInt(current[index]);
    if (difference !== BigInt(0)) return difference > BigInt(0);
  }
  return Boolean(current[4]);
}