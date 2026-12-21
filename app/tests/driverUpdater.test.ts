import { describe, expect, it } from 'vitest';
import {
  parseFwupdmgrJson,
  parseUbuntuDriversOutput,
  parseWin32PnpJson,
} from '../core/updates/driverUpdater';

describe('driverUpdater', () => {
  it('parses ubuntu-drivers devices output', () => {
    const sample = [
      '== /sys/devices/pci0000:00/0000:00:02.0 ==',
      'vendor   : NVIDIA Corporation',
      'model    : GeForce RTX 4070',
      'driver   : nvidia-driver-550 - distro non-free recommended',
      'driver   : xserver-xorg-video-nouveau - distro free builtin',
    ].join('\n');
    const items = parseUbuntuDriversOutput(sample);
    expect(items).toHaveLength(2);
    expect(items[0].installPackage).toBe('nvidia-driver-550');
    expect(items[0].status).toBe('update_available');
    expect(items[1].status).toBe('installed');
  });

  it('parses fwupdmgr JSON updates', () => {
    const json = JSON.stringify({
      Devices: [
        {
          DeviceId: 'dev-1',
          Name: 'System Firmware',
          Vendor: 'Dell',
          Version: '1.10.0',
          Releases: [{ Version: '1.12.0' }],
        },
        {
          DeviceId: 'dev-2',
          Name: 'No Updates Device',
          Version: '2.0.0',
          Releases: [],
        },
      ],
    });
    const items = parseFwupdmgrJson(json);
    expect(items).toHaveLength(1);
    expect(items[0].currentVersion).toBe('1.10.0');
    expect(items[0].availableVersion).toBe('1.12.0');
    expect(items[0].risk).toBe('risky');
  });

  it('parses Windows PnP JSON and flags non-OK devices', () => {
    const json = JSON.stringify([
      { Status: 'OK', Class: 'Display', FriendlyName: 'Intel UHD', InstanceId: 'PCI\\1' },
      { Status: 'Error', Class: 'Net', FriendlyName: 'Realtek WiFi', InstanceId: 'PCI\\2' },
    ]);
    const items = parseWin32PnpJson(json);
    expect(items).toHaveLength(2);
    expect(items[0].status).toBe('installed');
    expect(items[1].status).toBe('problem');
    expect(items[1].risk).toBe('caution');
  });
});
