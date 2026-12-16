import { APP_VERSION, isNewerStableVersion, type UpdateStatus } from "./app-version";

const CACHE_DURATION_MS = 60 * 60 * 1000;
const RETRY_DELAY_MS = 60 * 1000;
let cachedStatus: UpdateStatus | null = null;
let retryAfter = 0;
let pendingCheck: Promise<UpdateStatus> | null = null;

async function fetchLatestVersion(): Promise<UpdateStatus> {
  const response = await fetch("https://registry.npmjs.org/neoum/latest", {
    headers: { Accept: "application/json" },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!response.ok) throw new Error("The release registry is unavailable.");

  const release: unknown = await response.json();
  if (!release || typeof release !== "object" || !("name" in release) || release.name !== "neoum" || !("version" in release) || typeof release.version !== "string") {
    throw new Error("The release registry returned invalid metadata.");
  }

  const status: UpdateStatus = {
    latestVersion: release.version,
    updateAvailable: isNewerStableVersion(release.version, APP_VERSION),
    checkedAt: new Date().toISOString(),
  };
  cachedStatus = status;
  return status;
}

/* Share one request across visitors and briefly back off after failures.
   Expired results are never reported as a successful update check. */
export function getUpdateStatus(): Promise<UpdateStatus> {
  if (cachedStatus && Date.now() - Date.parse(cachedStatus.checkedAt) < CACHE_DURATION_MS) return Promise.resolve(cachedStatus);
  if (pendingCheck) return pendingCheck;
  if (Date.now() < retryAfter) return Promise.reject(new Error("Update checks are temporarily unavailable."));

  pendingCheck = fetchLatestVersion().catch((error: unknown) => {
    retryAfter = Date.now() + RETRY_DELAY_MS;
    throw error;
  }).finally(() => { pendingCheck = null; });
  return pendingCheck;
}