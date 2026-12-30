import { describe, expect, it } from 'vitest';
import {
  getContainerPurgeArgs,
  parseDockerSystemDfJson,
  parseHumanSizeToBytes,
  parseReclaimedSpaceOutput,
} from '../core/disk/containerCleaner';

describe('containerCleaner', () => {
  it('parses human-readable byte sizes accurately', () => {
    expect(parseHumanSizeToBytes('0B')).toBe(0);
    expect(parseHumanSizeToBytes('512kB')).toBe(512_000);
    expect(parseHumanSizeToBytes('2.5GB')).toBe(2_500_000_000);
    expect(parseHumanSizeToBytes('1.24GB (100%)')).toBe(1_240_000_000);
    expect(parseHumanSizeToBytes('1MiB')).toBe(1_048_576);
    expect(parseHumanSizeToBytes('invalid')).toBe(0);
  });

  it('parses Docker system df NDJSON into safe/caution/risky targets', () => {
    const ndjson = [
      JSON.stringify({ Type: 'Images', TotalCount: '5', Active: '2', Size: '3.2GB', Reclaimable: '1.8GB (56%)' }),
      JSON.stringify({ Type: 'Containers', TotalCount: '4', Active: '1', Size: '250MB', Reclaimable: '200MB (80%)' }),
      JSON.stringify({ Type: 'Local Volumes', TotalCount: '3', Active: '1', Size: '900MB', Reclaimable: '600MB (66%)' }),
      JSON.stringify({ Type: 'Build Cache', TotalCount: '18', Active: '0', Size: '4.1GB', Reclaimable: '4.1GB' }),
    ].join('\n');

    const targets = parseDockerSystemDfJson(ndjson, 'docker');
    const buildSafe = targets.find((t) => t.id === 'docker_build_cache');
    const buildAll = targets.find((t) => t.id === 'docker_build_cache_all');
    const dangling = targets.find((t) => t.id === 'docker_dangling_images');
    const unusedImgs = targets.find((t) => t.id === 'docker_unused_images');
    const containers = targets.find((t) => t.id === 'docker_stopped_containers');
    const volumes = targets.find((t) => t.id === 'docker_unused_volumes');
    const networks = targets.find((t) => t.id === 'docker_unused_networks');

    expect(buildSafe?.risk).toBe('safe');
    expect(buildSafe?.reclaimableBytes).toBe(4_100_000_000);
    expect(buildAll?.risk).toBe('caution');
    expect(dangling?.risk).toBe('safe');
    expect(unusedImgs?.risk).toBe('caution');
    expect(containers?.totalCount).toBe(3);
    expect(volumes?.risk).toBe('risky');
    expect(networks?.risk).toBe('safe');
  });

  it('parses Podman system df JSON array output', () => {
    const jsonArr = JSON.stringify([
      { Type: 'Images', TotalCount: 2, Active: 1, Size: '1.5GB', Reclaimable: '500MB' },
      { Type: 'Containers', TotalCount: 1, Active: 0, Size: '10MB', Reclaimable: '10MB' },
    ]);
    const targets = parseDockerSystemDfJson(jsonArr, 'podman');
    expect(targets.some((t) => t.id === 'podman_dangling_images')).toBe(true);
    expect(targets.some((t) => t.id === 'podman_stopped_containers')).toBe(true);
  });

  it('returns strictly allowlisted argv arrays and blocks storage_info', () => {
    expect(getContainerPurgeArgs('docker', 'build_cache')).toEqual(['builder', 'prune', '-f']);
    expect(getContainerPurgeArgs('docker', 'build_cache_all')).toEqual(['builder', 'prune', '-a', '-f']);
    expect(getContainerPurgeArgs('docker', 'unused_volumes')).toEqual(['volume', 'prune', '-f']);
    expect(getContainerPurgeArgs('docker', 'storage_info')).toBeNull();
  });

  it('parses Total reclaimed space output', () => {
    expect(parseReclaimedSpaceOutput('Deleted build cache...\nTotal reclaimed space: 2.41GB\n')).toBe(2_410_000_000);
    expect(parseReclaimedSpaceOutput('No reclaimed info')).toBeNull();
  });
});
