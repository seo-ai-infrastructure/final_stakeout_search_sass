import { createHash } from 'node:crypto';
import { chmod, mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { adbInstallApk, shell, transportFor } from './deviceShell';

type Phone = Parameters<typeof shell>[0] & { assertOwned(): Promise<void> };
type FocusArtifact = Readonly<{ url: string; sha256: string; version: string; abi: string; bytes: number }>;
type SetupDependencies = {
  shell: typeof shell;
  install: typeof adbInstallApk;
  transport: typeof transportFor;
  fetch: typeof fetch;
  tempRoot: string;
  log: (...args: unknown[]) => void;
};

const MAX_APK_BYTES = 150 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_MS = 90000;
const SETUP_TIMEOUT_MS = 240000;
const POINT_CAP_RESERVE_MS = 45000;
const PACKAGE_CHECK = 'pm list packages org.mozilla.focus';

// Mozilla's stable Focus release, downloaded and hashed from its official archive. No environment variable, request
// parameter or phone output can select the download URL or change the expected digest.
const FOCUS_APKS: readonly FocusArtifact[] = [
  {
    version: '161.0.1', abi: 'arm64-v8a', bytes: 115751713,
    url: 'https://archive.mozilla.org/pub/focus/releases/161.0.1/android/focus-161.0.1-android-arm64-v8a/focus-161.0.1.multi.android-arm64-v8a.apk',
    sha256: '9552ab65925326be208cacc0596a727389767eb1cba425e13a36079000c15227',
  },
  {
    version: '161.0.1', abi: 'armeabi-v7a', bytes: 112409413,
    url: 'https://archive.mozilla.org/pub/focus/releases/161.0.1/android/focus-161.0.1-android-armeabi-v7a/focus-161.0.1.multi.android-armeabi-v7a.apk',
    sha256: 'c3589ce4448fc12fb70af9265797e6648869cc9f43ca9689b06b7d5f1fca4ccd',
  },
];

function validateArtifact(artifact: FocusArtifact) {
  const url = new URL(artifact.url);
  if (url.origin !== 'https://archive.mozilla.org' || url.username || url.password || url.hash || url.search || !url.pathname.endsWith('.apk'))
    throw new Error('the Focus APK must be a pinned HTTPS archive.mozilla.org release');
  if (!/^[a-f0-9]{64}$/.test(artifact.sha256)) throw new Error('the Focus APK SHA-256 pin is missing or invalid');
  if (!Number.isSafeInteger(artifact.bytes) || artifact.bytes < 1 || artifact.bytes > MAX_APK_BYTES) throw new Error('the Focus APK size pin is missing or exceeds the limit');
}

async function downloadArtifact(artifact: FocusArtifact, deps: SetupDependencies): Promise<string> {
  validateArtifact(artifact);
  const signal = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS);
  // Redirects fail closed: the exact reviewed Mozilla URL must serve this artifact itself.
  const response = await deps.fetch(artifact.url, { redirect: 'error', signal });
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`the pinned Mozilla APK download returned HTTP ${response.status}`);
  }
  const length = response.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) !== artifact.bytes)) {
    await response.body.cancel().catch(() => {});
    throw new Error('the pinned Mozilla APK download length does not match the release');
  }
  const dir = await mkdtemp(join(deps.tempRoot, 'stakeout-focus-'));
  const path = join(dir, 'focus.apk');
  let file: Awaited<ReturnType<typeof open>> | undefined;
  const reader = response.body.getReader();
  try {
    file = await open(path, 'wx', 0o600);
    const hash = createHash('sha256');
    let bytes = 0;
    while (true) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > artifact.bytes || bytes > MAX_APK_BYTES) throw new Error('the pinned Mozilla APK exceeds the download size limit');
      hash.update(value);
      await file.writeFile(value);
    }
    if (bytes !== artifact.bytes) throw new Error('the pinned Mozilla APK download was incomplete');
    if (hash.digest('hex') !== artifact.sha256) throw new Error('the pinned Mozilla APK SHA-256 verification failed');
    await file.close();
    file = undefined;
    await chmod(path, 0o400);
    return path;
  } catch (e) {
    await reader.cancel().catch(() => {});
    await file?.close().catch(() => {});
    await rm(dir, { recursive: true, force: true });
    throw e;
  } finally {
    reader.releaseLock();
  }
}

/** Internal factory for deterministic tests; production uses only the source-pinned release below. */
export function createAppleBrowserSetup(artifacts: readonly FocusArtifact[], overrides: Partial<SetupDependencies> = {}) {
  const deps: SetupDependencies = { shell, install: adbInstallApk, transport: transportFor, fetch, tempRoot: tmpdir(), log: console.log, ...overrides };
  const cachedApks = new Map<string, Promise<string>>();
  const apk = (artifact: FocusArtifact) => {
    let cached = cachedApks.get(artifact.sha256);
    if (!cached) {
      cached = downloadArtifact(artifact, deps).catch((e) => {
        cachedApks.delete(artifact.sha256);
        throw e;
      });
      cachedApks.set(artifact.sha256, cached);
    }
    return cached;
  };
  // capturePoint calls this while holding its existing exclusive device lease, before recording
  // or an RPA task starts. Never replace or upgrade a browser already installed on that phone.
  return async (d: Phone, capAt?: number): Promise<'present' | 'installed'> => {
    const deadline = Math.min(Date.now() + SETUP_TIMEOUT_MS, (capAt ?? Infinity) - POINT_CAP_RESERVE_MS);
    const checkpoint = async () => {
      await d.assertOwned();
      if (Date.now() >= deadline) throw new Error('the phone setup time budget expired');
    };
    const installed = async () => {
      await checkpoint();
      const output = (await deps.shell(d, PACKAGE_CHECK, Math.min(15000, deadline - Date.now()))).trim();
      await checkpoint();
      if (!output) return false;
      const packages = output.split(/\r?\n/);
      if (packages.every((value) => /^package:[\w.]+$/.test(value))) return packages.includes('package:org.mozilla.focus');
      throw new Error('the phone did not return a valid Focus package check');
    };
    try {
      if (deps.transport(d) !== 'adb') throw new Error('Focus setup requires the ADB transport');
      if (await installed()) return 'present';
      const abis = (await deps.shell(d, 'getprop ro.product.cpu.abilist; getprop ro.product.cpu.abi', 15000)).trim().split(/[\s,]+/);
      await checkpoint();
      const artifact = artifacts.find((release) => abis.includes(release.abi));
      if (!artifact) throw new Error('the phone does not support a pinned Focus ABI');
      validateArtifact(artifact);
      deps.log('[apple-browser]', d.imageId, 'installing Firefox Focus', artifact.version, artifact.abi, 'from its verified Mozilla release');
      const path = await apk(artifact);
      await checkpoint();
      // A second check protects an app installed while the shared download was in progress.
      if (await installed()) return 'present';
      await checkpoint();
      let installError: unknown;
      try {
        await deps.install(d, path, deadline);
      } catch (e) {
        if (e instanceof Error && /^DEVICE_LEASE/.test(e.message)) throw e;
        installError = e;
      }
      // A transport timeout can hide a successful install. Inspect the package under the same
      // lease instead of retrying the mutation or replacing an app that may now be installed.
      await checkpoint();
      if (!(await installed())) throw installError ?? new Error('ADB completed but org.mozilla.focus is still missing');
      deps.log('[apple-browser]', d.imageId, 'Firefox Focus', artifact.version, 'installed and verified');
      return 'installed';
    } catch (e) {
      const reason = e instanceof Error ? e.message : 'unknown setup failure';
      if (/^DEVICE_LEASE/.test(reason)) throw e;
      throw new Error(`PHONE_APP_SETUP_FAILED Firefox Focus on ${d.imageId}: ${reason.slice(0, 260)}`);
    }
  };
}

export const ensureAppleBrowser = createAppleBrowserSetup(FOCUS_APKS);
