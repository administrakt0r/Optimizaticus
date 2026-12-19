import React from 'react';
import { BatteryCharging, Cpu, HardDrive, ShieldCheck } from 'lucide-react';
import type { SystemTelemetry } from '@core/types';
import { formatBytes } from '../components/SharedComponents';

export const OverviewView: React.FC<{
  telemetry: SystemTelemetry | null;
  onNavigate: (tab: string) => void;
}> = ({ telemetry, onNavigate }) => {
  if (!telemetry) {
    return <div className="card">Collecting live system telemetry...</div>;
  }

  const memPct = Math.round((telemetry.memUsedBytes / Math.max(1, telemetry.memTotalBytes)) * 100);
  const diskPct = telemetry.diskTotalBytes > 0 ? Math.round((telemetry.diskUsedBytes / telemetry.diskTotalBytes) * 100) : 0;

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">System Overview</h1>
          <p className="page-desc">
            {telemetry.osName} ({telemetry.arch}) &middot; Hostname: <span className="mono">{telemetry.hostname}</span> &middot;{' '}
            {telemetry.isAdmin ? 'Elevated Session' : 'Standard User (Least Privilege)'}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button className="btn btn-primary" onClick={() => onNavigate('tweaks')}>Configure Tweaks</button>
          <button className="btn" onClick={() => onNavigate('uninstaller')}>Bulk Uninstaller</button>
        </div>
      </div>

      <div className="grid-4">
        <div className="card">
          <div className="stat-label"><ShieldCheck size={13} /> Posture Score</div>
          <div className="stat-value" style={{ color: 'var(--safe)' }}>{telemetry.postureScore} / 100</div>
          <div className="stat-sub">Policy & optimization baseline</div>
        </div>

        <div className="card">
          <div className="stat-label"><Cpu size={13} /> CPU & Memory</div>
          <div className="stat-value">{telemetry.cpuLoadPercent}% / {memPct}%</div>
          <div className="stat-sub">
            {telemetry.cpuCores} cores &middot; {formatBytes(telemetry.memUsedBytes)} / {formatBytes(telemetry.memTotalBytes)}
          </div>
        </div>

        <div className="card">
          <div className="stat-label"><HardDrive size={13} /> Primary Storage</div>
          <div className="stat-value">{diskPct}% Used</div>
          <div className="stat-sub">
            {formatBytes(telemetry.diskUsedBytes)} / {formatBytes(telemetry.diskTotalBytes)}
          </div>
        </div>

        <div className="card">
          <div className="stat-label"><BatteryCharging size={13} /> Power & Thermal</div>
          <div className="stat-value">
            {telemetry.isLaptop ? `${telemetry.batteryPercent ?? '?'}%` : 'Desktop AC'}
          </div>
          <div className="stat-sub">
            {telemetry.isLaptop
              ? `${telemetry.batteryCharging ? 'Charging' : 'On Battery'}${telemetry.batteryHealthPercent ? ` · Health ${telemetry.batteryHealthPercent}%` : ''}`
              : telemetry.powerProfile || 'Balanced AC'}
          </div>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 15 }}>Security & Enterprise Guarantees</h3>
          <ul style={{ margin: 0, paddingLeft: 18, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 6 }}>
            <li>Zero shell string interpolation (`shell: false` parameterized execution only).</li>
            <li>No remote `curl | bash` or `irm | iex` scripts; deterministic local catalog only.</li>
            <li>Automatic pre-change SHA-256 backup snapshot prior to any batch apply or uninstall.</li>
            <li>Tamper-evident hash-chained audit log (`audit.jsonl`) with integrity verification.</li>
            <li>Zero background daemon footprint when closed (0% CPU / 0 MB RAM idle).</li>
          </ul>
        </div>

        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 15 }}>Quick Workflows</h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button className="btn" onClick={() => onNavigate('startup')}>Review Autostart Apps</button>
            <button className="btn" onClick={() => onNavigate('repair')}>Deep Cache Dry-Run</button>
            <button className="btn" onClick={() => onNavigate('backups')}>Manage Backups & Rollback</button>
            <button className="btn" onClick={() => onNavigate('audit')}>Verify Audit Log Chain</button>
          </div>
          <p className="stat-sub" style={{ marginTop: 12 }}>
            CPU Model: <span className="mono">{telemetry.cpuModel}</span>
          </p>
        </div>
      </div>
    </div>
  );
};
