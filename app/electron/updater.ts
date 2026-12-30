import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import type {
  GitHubReleaseAssetInfo,
  GitHubUpdateCheckResult,
  UpdateCheckResult,
  UpdateDownloadResult,
} from '../core/types';

export const DEFAULT_GITHUB_REPO = 'administrakt0r/Optimizaticus';
export const GITHUB_REPO_URL = `https://github.com/${DEFAULT_GITHUB_REPO}`;
export const GITHUB_DOCS_BASE_URL = `${GITHUB_REPO_URL}/blob/main/docs/FEATURES.md`;

const ALLOWED_GITHUB_HOSTS = new Set([
  'github.com',
  'api.github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'github-releases.githubusercontent.com',
]);

export interface SignedUpdateManifest {
  version: string;
  publishedAt: string;
  releaseNotes: string;
  sha256: string;
  downloadUrl: string;
}

/**
 * Default pinned Ed25519 public key (PEM SPKI) for verifying Optimizaticus release manifests.
 * Enterprises can override with their internal signing key in Settings.
 */
export const DEFAULT_UPDATE_PUBLIC_KEY_PEM = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAz6L0R7lI5b6p2mV9hN9c1s5X3n1v7n3K8d5H1c0uX4E=
-----END PUBLIC KEY-----`;

export function verifyManifestSignature(
  manifestJson: string,
  signatureBase64: string,
  publicKeyPem: string = DEFAULT_UPDATE_PUBLIC_KEY_PEM,
): boolean {
  try {
    const pubKey = crypto.createPublicKey(publicKeyPem);
    const sig = Buffer.from(signatureBase64.trim(), 'base64');
    return crypto.verify(null, Buffer.from(manifestJson, 'utf8'), pubKey, sig);
  } catch {
    return false;
  }
}

export function verifyArtifactSha256(filePath: string, expectedSha256Hex: string): boolean {
  if (!fs.existsSync(filePath)) return false;
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(filePath);
  hash.update(data);
  const actual = hash.digest('hex').toLowerCase();
  return crypto.timingSafeEqual(Buffer.from(actual, 'utf8'), Buffer.from(expectedSha256Hex.toLowerCase(), 'utf8'));
}

export function compareSemver(a: string, b: string): number {
  const pa = a.replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.replace(/^v/, '').split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function fetchHttpsText(urlString: string): Promise<string> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(urlString);
    } catch {
      reject(new Error('Invalid update URL'));
      return;
    }
    if (parsed.protocol !== 'https:') {
      reject(new Error('Refused non-HTTPS update URL'));
      return;
    }

    const req = https.get(
      parsed,
      {
        timeout: 10_000,
        headers: { 'User-Agent': 'Optimizaticus-Updater/1.0' },
      },
      (res) => {
        if (res.statusCode !== 200) {
          reject(new Error(`HTTP ${res.statusCode ?? 'error'}`));
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          if (body.length + chunk.length > 512_000) {
            req.destroy();
            reject(new Error('Update manifest exceeded max allowed size'));
            return;
          }
          body += chunk;
        });
        res.on('end', () => resolve(body));
      },
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('Update check timed out'));
    });
  });
}

export async function checkSignedUpdate(
  currentVersion: string,
  manifestUrl: string,
  publicKeyPem: string = DEFAULT_UPDATE_PUBLIC_KEY_PEM,
): Promise<UpdateCheckResult> {
  try {
    const rawEnvelope = await fetchHttpsText(manifestUrl);
    const envelope = JSON.parse(rawEnvelope) as { manifest: string; signature: string };
    if (!envelope.manifest || !envelope.signature) {
      return {
        currentVersion,
        latestVersion: currentVersion,
        updateAvailable: false,
        verifiedSignature: false,
        error: 'Malformed signed manifest envelope',
      };
    }

    const verified = verifyManifestSignature(envelope.manifest, envelope.signature, publicKeyPem);
    if (!verified) {
      return {
        currentVersion,
        latestVersion: currentVersion,
        updateAvailable: false,
        verifiedSignature: false,
        error: 'Ed25519 signature verification FAILED — update rejected',
      };
    }

    const manifest = JSON.parse(envelope.manifest) as SignedUpdateManifest;
    if (!manifest.downloadUrl.startsWith('https://')) {
      return {
        currentVersion,
        latestVersion: currentVersion,
        updateAvailable: false,
        verifiedSignature: false,
        error: 'Manifest downloadUrl must use HTTPS',
      };
    }

    const updateAvailable = compareSemver(manifest.version, currentVersion) > 0;
    return {
      currentVersion,
      latestVersion: manifest.version,
      updateAvailable,
      verifiedSignature: true,
      sha256: manifest.sha256,
      releaseNotes: manifest.releaseNotes,
      downloadUrl: manifest.downloadUrl,
    };
  } catch (err) {
    return {
      currentVersion,
      latestVersion: currentVersion,
      updateAvailable: false,
      verifiedSignature: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/**
 * Validates that an update download URL uses HTTPS and points to an official
 * GitHub domain or GitHub release-asset CDN host.
 */
export function isAllowedGitHubDownloadHost(urlString: string): boolean {
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol !== 'https:') return false;
    return ALLOWED_GITHUB_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Parses a SHA256SUMS.txt file into a lowercase filename -> hex digest Map.
 */
export function parseSha256Sums(content: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (m) {
      const digest = m[1].toLowerCase();
      const file = path.basename(m[2].trim());
      map.set(file, digest);
    }
  }
  return map;
}

/**
 * Selects the most appropriate installer asset for the given platform & arch.
 */
export function selectPlatformReleaseAsset(
  assets: GitHubReleaseAssetInfo[],
  platform: NodeJS.Platform = process.platform,
  arch: string = process.arch,
): GitHubReleaseAssetInfo | undefined {
  const candidates = assets.filter((a) => {
    const lower = a.name.toLowerCase();
    return (
      !lower.includes('sha256sums') &&
      !lower.endsWith('.sig') &&
      !lower.endsWith('.blockmap') &&
      lower !== 'manifest.json' &&
      !lower.endsWith('.yml')
    );
  });
  if (candidates.length === 0) return undefined;

  const archMatches = (name: string): boolean => {
    const l = name.toLowerCase();
    if (arch === 'x64') return l.includes('x86_64') || l.includes('amd64') || l.includes('x64');
    if (arch === 'arm64') return l.includes('arm64') || l.includes('aarch64');
    return true;
  };

  if (platform === 'linux') {
    const score = (name: string): number => {
      const l = name.toLowerCase();
      let s = 0;
      if (l.endsWith('.appimage')) s += 100;
      else if (l.endsWith('.deb')) s += 80;
      else if (l.endsWith('.rpm')) s += 50;
      else if (l.endsWith('.tar.gz')) s += 20;
      if (archMatches(l)) s += 10;
      return s;
    };
    const ranked = candidates
      .filter((a) => score(a.name) > 0)
      .sort((a, b) => score(b.name) - score(a.name));
    return ranked[0];
  }

  if (platform === 'win32') {
    const score = (name: string): number => {
      const l = name.toLowerCase();
      let s = 0;
      if (l.endsWith('.exe') && (l.includes('setup') || l.includes('nsis') || l.includes('installer'))) s += 110;
      else if (l.endsWith('.msi')) s += 100;
      else if (l.endsWith('.exe')) s += 80;
      else if (l.endsWith('.zip')) s += 30;
      if (archMatches(l)) s += 10;
      return s;
    };
    const ranked = candidates
      .filter((a) => score(a.name) > 0)
      .sort((a, b) => score(b.name) - score(a.name));
    return ranked[0];
  }

  return candidates[0];
}

function fetchHttpsWithRedirects(
  urlString: string,
  headers: Record<string, string>,
  maxBytes = 512_000,
  redirectsLeft = 5,
): Promise<{ statusCode: number; body: string }> {
  return new Promise((resolve, reject) => {
    if (!isAllowedGitHubDownloadHost(urlString)) {
      reject(new Error('Refused update request to untrusted or non-HTTPS host'));
      return;
    }
    const parsed = new URL(urlString);
    const req = https.get(
      parsed,
      {
        timeout: 15_000,
        minVersion: 'TLSv1.2',
        headers,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if ([301, 302, 303, 307, 308].includes(status) && res.headers.location && redirectsLeft > 0) {
          res.resume();
          const nextUrl = new URL(res.headers.location, parsed).toString();
          fetchHttpsWithRedirects(nextUrl, headers, maxBytes, redirectsLeft - 1).then(resolve, reject);
          return;
        }
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          if (body.length + chunk.length > maxBytes) {
            req.destroy();
            reject(new Error('Response exceeded maximum allowed size'));
            return;
          }
          body += chunk;
        });
        res.on('end', () => resolve({ statusCode: status, body }));
      },
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('GitHub update check timed out'));
    });
  });
}

interface RawGitHubAsset {
  name?: string;
  size?: number;
  browser_download_url?: string;
  digest?: string | null;
  content_type?: string;
}

interface RawGitHubRelease {
  tag_name?: string;
  name?: string;
  body?: string;
  published_at?: string;
  html_url?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: RawGitHubAsset[];
}

export async function checkGitHubReleaseUpdate(
  currentVersion: string,
  repo: string = DEFAULT_GITHUB_REPO,
  includePrerelease = false,
  platform: NodeJS.Platform = process.platform,
): Promise<GitHubUpdateCheckResult> {
  const safeRepo = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) ? repo : DEFAULT_GITHUB_REPO;
  const endpoint = includePrerelease
    ? `https://api.github.com/repos/${safeRepo}/releases?per_page=10`
    : `https://api.github.com/repos/${safeRepo}/releases/latest`;

  try {
    const res = await fetchHttpsWithRedirects(endpoint, {
      'User-Agent': `Optimizaticus/${currentVersion}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    });

    if (res.statusCode === 404) {
      return {
        currentVersion,
        latestVersion: currentVersion,
        updateAvailable: false,
        repo: safeRepo,
        assets: [],
        releasePageUrl: `https://github.com/${safeRepo}/releases`,
        error: 'No published releases found on GitHub yet.',
      };
    }

    if (res.statusCode === 403 || res.statusCode === 429) {
      return {
        currentVersion,
        latestVersion: currentVersion,
        updateAvailable: false,
        repo: safeRepo,
        assets: [],
        releasePageUrl: `https://github.com/${safeRepo}/releases`,
        error: 'GitHub API rate limit reached. Try again later or open Releases in your browser.',
      };
    }

    if (res.statusCode !== 200) {
      return {
        currentVersion,
        latestVersion: currentVersion,
        updateAvailable: false,
        repo: safeRepo,
        assets: [],
        releasePageUrl: `https://github.com/${safeRepo}/releases`,
        error: `GitHub API returned HTTP ${res.statusCode}.`,
      };
    }

    let release: RawGitHubRelease | undefined;
    const parsed = JSON.parse(res.body) as RawGitHubRelease | RawGitHubRelease[];
    if (Array.isArray(parsed)) {
      release = parsed.find((r) => !r.draft && (includePrerelease || !r.prerelease));
    } else {
      release = parsed;
    }

    if (!release || !release.tag_name) {
      return {
        currentVersion,
        latestVersion: currentVersion,
        updateAvailable: false,
        repo: safeRepo,
        assets: [],
        releasePageUrl: `https://github.com/${safeRepo}/releases`,
        error: 'No matching release tags found on GitHub.',
      };
    }

    const latestVersion = release.tag_name.replace(/^v/i, '').trim();
    const assets: GitHubReleaseAssetInfo[] = (release.assets ?? [])
      .filter((a) => a.name && a.browser_download_url)
      .map((a) => {
        const digestStr = typeof a.digest === 'string' && a.digest.startsWith('sha256:')
          ? a.digest.slice('sha256:'.length).toLowerCase()
          : undefined;
        return {
          name: a.name!,
          sizeBytes: typeof a.size === 'number' ? a.size : 0,
          downloadUrl: a.browser_download_url!,
          sha256: digestStr,
          contentType: a.content_type,
        };
      });

    // If SHA256SUMS.txt is attached, enrich asset checksums when GitHub digest is absent
    const sumsAsset = assets.find((a) => a.name.toLowerCase() === 'sha256sums.txt');
    if (sumsAsset && assets.some((a) => !a.sha256)) {
      try {
        const sumsRes = await fetchHttpsWithRedirects(
          sumsAsset.downloadUrl,
          { 'User-Agent': `Optimizaticus/${currentVersion}` },
          256_000,
        );
        if (sumsRes.statusCode === 200) {
          const sumsMap = parseSha256Sums(sumsRes.body);
          for (const asset of assets) {
            if (!asset.sha256 && sumsMap.has(asset.name)) {
              asset.sha256 = sumsMap.get(asset.name);
            }
          }
        }
      } catch {
        // non-fatal: proceed without SHA256SUMS enrichment
      }
    }

    const recommendedAsset = selectPlatformReleaseAsset(assets, platform);
    const updateAvailable = compareSemver(latestVersion, currentVersion) > 0;

    return {
      currentVersion,
      latestVersion,
      updateAvailable,
      repo: safeRepo,
      releaseName: release.name || release.tag_name,
      releaseNotes: release.body || '',
      publishedAt: release.published_at,
      releasePageUrl: release.html_url || `https://github.com/${safeRepo}/releases`,
      recommendedAsset,
      assets,
    };
  } catch (err) {
    return {
      currentVersion,
      latestVersion: currentVersion,
      updateAvailable: false,
      repo: safeRepo,
      assets: [],
      releasePageUrl: `https://github.com/${safeRepo}/releases`,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export function downloadGitHubReleaseAsset(
  opts: {
    downloadUrl: string;
    destDir: string;
    fileName: string;
    expectedSha256?: string;
  },
  onProgress?: (p: { downloadedBytes: number; totalBytes: number; percent: number }) => void,
): Promise<UpdateDownloadResult> {
  return new Promise((resolve) => {
    const safeFileName = path.basename(opts.fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
    if (!safeFileName || safeFileName === '.' || safeFileName === '..') {
      resolve({ ok: false, message: 'Invalid update asset filename.' });
      return;
    }
    if (!isAllowedGitHubDownloadHost(opts.downloadUrl)) {
      resolve({ ok: false, message: 'Download URL must be HTTPS on an official GitHub host.' });
      return;
    }

    try {
      fs.mkdirSync(opts.destDir, { recursive: true });
    } catch (err) {
      resolve({ ok: false, message: `Unable to create downloads folder: ${String(err)}` });
      return;
    }

    const finalPath = path.join(opts.destDir, safeFileName);
    const partPath = `${finalPath}.part`;

    const cleanupPart = (): void => {
      try {
        if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
      } catch {
        // ignore cleanup error
      }
    };

    const startStream = (urlStr: string, redirectsLeft: number): void => {
      if (!isAllowedGitHubDownloadHost(urlStr)) {
        cleanupPart();
        resolve({ ok: false, message: 'Redirect blocked: untrusted or non-HTTPS download host.' });
        return;
      }

      const parsed = new URL(urlStr);
      const req = https.get(
        parsed,
        {
          timeout: 60_000,
          minVersion: 'TLSv1.2',
          headers: { 'User-Agent': 'Optimizaticus-Updater/1.1' },
        },
        (res) => {
          const status = res.statusCode ?? 0;
          if ([301, 302, 303, 307, 308].includes(status) && res.headers.location && redirectsLeft > 0) {
            res.resume();
            const nextUrl = new URL(res.headers.location, parsed).toString();
            startStream(nextUrl, redirectsLeft - 1);
            return;
          }
          if (status !== 200) {
            res.resume();
            cleanupPart();
            resolve({ ok: false, message: `GitHub asset download failed (HTTP ${status}).` });
            return;
          }

          const totalBytes = Number.parseInt(String(res.headers['content-length'] ?? '0'), 10) || 0;
          let downloadedBytes = 0;
          let lastEmit = 0;
          const hash = crypto.createHash('sha256');
          const fileStream = fs.createWriteStream(partPath);

          res.on('data', (chunk: Buffer) => {
            downloadedBytes += chunk.length;
            hash.update(chunk);
            const now = Date.now();
            if (onProgress && now - lastEmit >= 120) {
              lastEmit = now;
              const percent = totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)) : 50;
              onProgress({ downloadedBytes, totalBytes, percent });
            }
          });

          res.pipe(fileStream);

          fileStream.on('finish', () => {
            fileStream.close(() => {
              const actualSha256 = hash.digest('hex').toLowerCase();
              let sha256Verified: boolean | undefined;

              if (opts.expectedSha256) {
                const expected = opts.expectedSha256.toLowerCase();
                if (
                  expected.length !== actualSha256.length ||
                  !crypto.timingSafeEqual(Buffer.from(actualSha256, 'utf8'), Buffer.from(expected, 'utf8'))
                ) {
                  cleanupPart();
                  resolve({
                    ok: false,
                    sha256: actualSha256,
                    sha256Verified: false,
                    bytesDownloaded: downloadedBytes,
                    message: 'SHA-256 verification FAILED — downloaded file was discarded for your safety.',
                  });
                  return;
                }
                sha256Verified = true;
              }

              try {
                fs.renameSync(partPath, finalPath);
              } catch (err) {
                cleanupPart();
                resolve({ ok: false, message: `Failed to save downloaded update: ${String(err)}` });
                return;
              }

              if (onProgress) {
                onProgress({ downloadedBytes, totalBytes: totalBytes || downloadedBytes, percent: 100 });
              }

              resolve({
                ok: true,
                filePath: finalPath,
                sha256: actualSha256,
                sha256Verified,
                bytesDownloaded: downloadedBytes,
                message: sha256Verified
                  ? `Downloaded & SHA-256 verified ${safeFileName}`
                  : `Downloaded ${safeFileName} (no SHA-256 checksum provided by release)`,
              });
            });
          });

          fileStream.on('error', (err) => {
            cleanupPart();
            resolve({ ok: false, message: `Disk write error: ${err.message}` });
          });

          res.on('error', (err) => {
            fileStream.destroy();
            cleanupPart();
            resolve({ ok: false, message: `Download stream interrupted: ${err.message}` });
          });
        },
      );

      req.on('error', (err) => {
        cleanupPart();
        resolve({ ok: false, message: `Network error: ${err.message}` });
      });

      req.on('timeout', () => {
        req.destroy();
        cleanupPart();
        resolve({ ok: false, message: 'Download timed out.' });
      });
    };

    startStream(opts.downloadUrl, 5);
  });
}
