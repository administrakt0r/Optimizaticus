import { describe, expect, it } from 'vitest';
import {
  isAllowedGitHubDownloadHost,
  parseSha256Sums,
  selectPlatformReleaseAsset,
} from '../electron/updater';

describe('GitHub Releases updater helpers', () => {
  it('allows only HTTPS official GitHub release hosts', () => {
    expect(isAllowedGitHubDownloadHost('https://api.github.com/repos/administrakt0r/Optimizaticus/releases/latest')).toBe(true);
    expect(isAllowedGitHubDownloadHost('https://github.com/administrakt0r/Optimizaticus/releases/download/v1.1.0/Optimizaticus.AppImage')).toBe(true);
    expect(isAllowedGitHubDownloadHost('https://objects.githubusercontent.com/some/asset')).toBe(true);
    expect(isAllowedGitHubDownloadHost('https://release-assets.githubusercontent.com/some/asset')).toBe(true);
    expect(isAllowedGitHubDownloadHost('http://github.com/administrakt0r/Optimizaticus')).toBe(false);
    expect(isAllowedGitHubDownloadHost('https://evil.example.com/Optimizaticus.AppImage')).toBe(false);
  });

  it('parses SHA256SUMS.txt accurately', () => {
    const hashA = 'a'.repeat(64);
    const hashB = 'b'.repeat(64);
    const sums = parseSha256Sums(`${hashA}  Optimizaticus-1.1.0.AppImage\n${hashB} *./Optimizaticus-Setup-1.1.0.exe\n# comment\n`);
    expect(sums.get('Optimizaticus-1.1.0.AppImage')).toBe(hashA);
    expect(sums.get('Optimizaticus-Setup-1.1.0.exe')).toBe(hashB);
  });

  it('selects best asset for Linux and Windows platforms', () => {
    const assets = [
      { name: 'SHA256SUMS.txt', sizeBytes: 256, downloadUrl: 'https://github.com/x/SHA256SUMS.txt' },
      { name: 'Optimizaticus-1.1.0-x86_64.AppImage', sizeBytes: 100, downloadUrl: 'https://github.com/x/app.AppImage' },
      { name: 'Optimizaticus-1.1.0-amd64.deb', sizeBytes: 90, downloadUrl: 'https://github.com/x/app.deb' },
      { name: 'Optimizaticus-Setup-1.1.0.exe', sizeBytes: 110, downloadUrl: 'https://github.com/x/setup.exe' },
      { name: 'Optimizaticus-Portable-1.1.0.exe', sizeBytes: 105, downloadUrl: 'https://github.com/x/portable.exe' },
    ];

    expect(selectPlatformReleaseAsset(assets, 'linux', 'x64')?.name).toBe('Optimizaticus-1.1.0-x86_64.AppImage');
    expect(selectPlatformReleaseAsset(assets, 'win32', 'x64')?.name).toBe('Optimizaticus-Setup-1.1.0.exe');
  });
});
