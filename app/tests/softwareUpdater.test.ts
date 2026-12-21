import { describe, expect, it } from 'vitest';
import {
  parseAptUpgradable,
  parseFlatpakUpdates,
  parseSnapUpdates,
  parseWingetUpgrades,
} from '../core/updates/softwareUpdater';

describe('softwareUpdater', () => {
  it('parses apt list --upgradable output and marks kernel/security packages caution', () => {
    const sample = [
      'Listing... Done',
      'curl/noble-updates 8.5.0-2ubuntu10.6 amd64 [upgradable from: 8.5.0-2ubuntu10.5]',
      'openssl/noble-updates 3.0.13-0ubuntu3.4 amd64 [upgradable from: 3.0.13-0ubuntu3.3]',
    ].join('\n');
    const items = parseAptUpgradable(sample);
    expect(items).toHaveLength(2);
    expect(items[0].risk).toBe('safe');
    expect(items[0].packageId).toBe('curl');
    expect(items[1].risk).toBe('caution');
  });

  it('parses flatpak and snap updates', () => {
    const fp = 'Firefox\torg.mozilla.firefox\t134.0\nVLC\torg.videolan.VLC\t3.0.21';
    const fpItems = parseFlatpakUpdates(fp);
    expect(fpItems).toHaveLength(2);
    expect(fpItems[0].packageId).toBe('org.mozilla.firefox');

    const snap = [
      'Name     Version   Rev    Tracking       Publisher   Notes',
      'code     1.95.0    174    latest/stable  vscode**    classic',
    ].join('\n');
    const snapItems = parseSnapUpdates(snap);
    expect(snapItems).toHaveLength(1);
    expect(snapItems[0].packageId).toBe('code');
  });

  it('parses winget upgrade table output', () => {
    const sample = [
      'Name             Id                  Version  Available  Source',
      '---------------------------------------------------------------',
      '7-Zip 24.01      7zip.7zip           24.01    24.09      winget',
      'Git              Git.Git             2.45.0   2.47.1     winget',
      '2 upgrades available.',
    ].join('\n');
    const items = parseWingetUpgrades(sample);
    expect(items).toHaveLength(2);
    expect(items[0].packageId).toBe('7zip.7zip');
    expect(items[1].availableVersion).toBe('2.47.1');
  });
});
