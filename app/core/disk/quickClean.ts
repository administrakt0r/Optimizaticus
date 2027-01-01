import type { CleanupTarget } from '../types';

/** What one-click cleaning may offer: rebuildable, no administrator rights, plain folders. */
export function quickCleanCandidates(targets: CleanupTarget[]): CleanupTarget[] {
  return targets
    .filter((t) => t.risk === 'safe' && !t.requiresAdmin && !t.commandBacked && t.sizeBytes > 0)
    .sort((a, b) => b.sizeBytes - a.sizeBytes);
}
