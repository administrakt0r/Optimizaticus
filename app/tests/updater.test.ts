import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { compareSemver, verifyArtifactSha256, verifyManifestSignature } from '../electron/updater';

const tempDirs: string[] = [];

afterEach(() => {
  for (const d of tempDirs.splice(0)) {
    fs.rmSync(d, { recursive: true, force: true });
  }
});

describe('Signed Updater verification', () => {
  it('verifies valid Ed25519 manifest signature and rejects tampered manifest', () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const pubPem = publicKey.export({ type: 'spki', format: 'pem' }).toString();

    const manifest = JSON.stringify({
      version: '1.1.0',
      publishedAt: '2026-12-17T00:00:00Z',
      releaseNotes: 'Security fixes',
      sha256: 'a'.repeat(64),
      downloadUrl: 'https://releases.optimizaticus.example/v1.1.0.AppImage',
    });

    const sig = crypto.sign(null, Buffer.from(manifest, 'utf8'), privateKey).toString('base64');

    expect(verifyManifestSignature(manifest, sig, pubPem)).toBe(true);
    expect(verifyManifestSignature(manifest.replace('1.1.0', '9.9.9'), sig, pubPem)).toBe(false);
  });

  it('verifies SHA-256 artifact digest accurately', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'opt-upd-'));
    tempDirs.push(tmp);
    const artifact = path.join(tmp, 'update.bin');
    fs.writeFileSync(artifact, 'optimizaticus-release-binary', 'utf8');

    const expected = crypto.createHash('sha256').update('optimizaticus-release-binary').digest('hex');
    expect(verifyArtifactSha256(artifact, expected)).toBe(true);
    expect(verifyArtifactSha256(artifact, '0'.repeat(64))).toBe(false);
  });

  it('compares semver versions accurately', () => {
    expect(compareSemver('1.1.0', '1.0.0')).toBeGreaterThan(0);
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('1.0.0', '2.0.0')).toBeLessThan(0);
  });
});
