import type { PresetId } from '../types';

export interface PresetDefinition {
  id: PresetId;
  name: string;
  description: string;
  audience: string;
}

export const PRESET_DEFINITIONS: PresetDefinition[] = [
  {
    id: 'recommended',
    name: 'Enterprise Recommended (Safe)',
    description: 'Applies only low-risk privacy, SSD maintenance, and responsiveness improvements without disabling core OS features.',
    audience: 'General workstations & laptops',
  },
  {
    id: 'laptop_battery',
    name: 'Laptop Battery & Thermal',
    description: 'Prioritizes power efficiency, balanced CPU governor, USB power savings, and reduced background wakeups.',
    audience: 'Mobile & ultrabook devices',
  },
  {
    id: 'gaming_latency',
    name: 'Gaming & Low Latency',
    description: 'Reduces input/network latency, tunes memory swappiness, and disables background overlays/indexing.',
    audience: 'Desktop workstations & gaming rigs',
  },
  {
    id: 'enterprise_hardened',
    name: 'Enterprise Hardened',
    description: 'Disables OS telemetry, advertising IDs, legacy SMB/LLMNR protocols, and applies clean Quad9 DNS.',
    audience: 'Security-sensitive corporate endpoints',
  },
  {
    id: 'minimal',
    name: 'Minimal Baseline',
    description: 'Strips only telemetry and crash reporting while leaving all power, network, and UI defaults untouched.',
    audience: 'Conservative administrators',
  },
];
