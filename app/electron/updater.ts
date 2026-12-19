import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import type { UpdateCheckResult } from '../core/types';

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
