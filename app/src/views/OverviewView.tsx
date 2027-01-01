import React, { useEffect, useState } from 'react';
import { BatteryCharging, CheckCircle2, Cpu, HardDrive, Loader2, Power, ShieldCheck, Zap } from 'lucide-react';
import type { SystemTelemetry } from '@core/types';
import { DocHelpButton } from '../components/FeatureGuideModal';
import { formatBytes } from '../components/SharedComponents';
import { FreeSpaceCard } from '../components/FreeSpaceCard';
import { MemoryCard } from '../components/MemoryCard';
import { Loading } from '../components/BusyBar';

export const OverviewView: React.FC<{
  telemetry: SystemTelemetry | null;
  onNavigate: (tab: string) => void;
  onRefreshOverview?: () => Promise<void>;
  onNotify?: (msg: string) => void;
}> = ({ telemetry, onNavigate, onRefreshOverview, onNotify }) => {
  const [minutesInput, setMinutesInput] = useState('30');
  const [scheduledForIso, setScheduledForIso] = useState<string | null>(null);
  const [shutdownBusy, setShutdownBusy] = useState(false);
  const [shutdownMsg, setShutdownMsg] = useState<string | null>(null);

  const [boostState, setBoostState] = useState<'idle' | 'boosting' | 'done'>('idle');
  const [boostProgress, setBoostProgress] = useState(0);
  const [boostStatus, setBoostStatus] = useState<string | null>(null);

  const handleSpeedUpNow = async () => {
    if (boostState === 'boosting') return;
    setBoostState('boosting');
    setBoostProgress(20);
    setBoostStatus('Scanning CPU load, memory pressure, and pending safe tweaks...');

    try {
      const tweaks = await window.optimizaticus.listTweaks();
      const safePending = tweaks.filter((t) => t.risk === 'safe' && t.supported && !t.applied);
      setBoostProgress(45);

      let appliedCount = 0;
      if (safePending.length > 0) {
        setBoostStatus(`Applying ${safePending.length} safe performance tweak(s)...`);
        const res = await window.optimizaticus.applyTweaks(safePending.map((t) => t.id));
        appliedCount = res.results.filter((r) => r.ok).length;
      }

      setBoostProgress(80);
      setBoostStatus('Refreshing system readings...');
      if (onRefreshOverview) {
        await onRefreshOverview();
      }

      setBoostProgress(100);
      setBoostState('done');
      const summary =
        appliedCount > 0
          ? `Boost complete! Applied ${appliedCount} safe tweak(s) and refreshed system metrics.`
          : 'System is already tuned! All safe tweaks are applied and telemetry refreshed.';
      setBoostStatus(summary);
      onNotify?.(summary);
    } catch (err) {
      setBoostState('idle');
      setBoostProgress(0);
      const msg = err instanceof Error ? err.message : 'Speed-up run failed.';
      setBoostStatus(msg);
      onNotify?.(msg);
    }
  };

  useEffect(() => {
    window.optimizaticus
      .getShutdownStatus()
      .then((s) => setScheduledForIso(s.scheduled && s.scheduledForIso ? s.scheduledForIso : null))
      .catch(() => {});
  }, []);

  const handleScheduleShutdown = async (overrideMinutes?: number) => {
    const mins = overrideMinutes ?? Number.parseInt(minutesInput, 10);
    if (!Number.isInteger(mins) || mins < 1 || mins > 1440) {
      setShutdownMsg('Enter a whole number between 1 and 1440 minutes.');
      return;
    }
    setShutdownBusy(true);
    setShutdownMsg(null);
    try {
      const res = await window.optimizaticus.scheduleShutdown(mins);
      setShutdownMsg(res.message);
      setScheduledForIso(res.status.scheduled && res.status.scheduledForIso ? res.status.scheduledForIso : null);
    } catch (err) {
      setShutdownMsg(err instanceof Error ? err.message : 'Failed to schedule shutdown.');
    } finally {
      setShutdownBusy(false);
    }
  };

  const handleCancelShutdown = async () => {
    setShutdownBusy(true);
    setShutdownMsg(null);
    try {
      const res = await window.optimizaticus.cancelShutdown();
      setShutdownMsg(res.message);
      if (res.ok) setScheduledForIso(null);
    } catch (err) {
      setShutdownMsg(err instanceof Error ? err.message : 'Failed to cancel shutdown.');
    } finally {
      setShutdownBusy(false);
    }
  };

  if (!telemetry) {
    return <Loading label="Reading your system…" />;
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
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <DocHelpButton docId="overview-health" />
          <button className="btn btn-primary" onClick={() => onNavigate('tweaks')}>Configure Tweaks</button>
          <button className="btn" onClick={() => onNavigate('uninstaller')}>Bulk Uninstaller</button>
        </div>
      </div>

      <div className="boost-hero">
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, flex: 1, minWidth: 240 }}>
          <div className={`boost-orb ${boostState}`}>
            {boostState === 'boosting' ? (
              <Loader2 size={24} className="spin-icon" />
            ) : boostState === 'done' ? (
              <CheckCircle2 size={26} />
            ) : (
              <Zap size={24} />
            )}
          </div>
          <div style={{ flex: 1 }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>Speed Up System Now</h2>
            <p className="stat-sub" style={{ margin: '3px 0 0' }}>
              {boostStatus ??
                'Applies the low-risk performance tweaks that are still off. You can undo them under Backups & Rollback.'}
            </p>
            {boostState !== 'idle' && (
              <div className="boost-progress-track">
                <div
                  className={`boost-progress-fill ${boostState === 'boosting' ? 'active' : 'done'}`}
                  style={{ width: `${boostProgress}%` }}
                />
              </div>
            )}
          </div>
        </div>
        <button
          className="btn btn-primary"
          style={{ padding: '10px 18px', fontSize: 13.5 }}
          disabled={boostState === 'boosting'}
          onClick={() => void handleSpeedUpNow()}
        >
          <Zap size={15} />
          {boostState === 'boosting' ? 'Boosting...' : boostState === 'done' ? 'Boost Again' : 'Speed Up Now'}
        </button>
      </div>

      <FreeSpaceCard onDone={() => onRefreshOverview?.()} />
      <MemoryCard onNavigate={onNavigate} />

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

      <div className="card" style={{ marginTop: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 15, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Power size={15} /> Scheduled Shutdown Timer
            </h3>
            <p className="stat-sub" style={{ margin: '4px 0 0' }}>
              Turn off this PC automatically after a set number of minutes using the native OS scheduler (0 background daemons).
            </p>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
            {[15, 30, 60, 120].map((m) => (
              <button
                key={m}
                className="btn"
                disabled={shutdownBusy}
                onClick={() => {
                  setMinutesInput(String(m));
                  void handleScheduleShutdown(m);
                }}
              >
                {m}m
              </button>
            ))}
            <input
              type="number"
              min={1}
              max={1440}
              value={minutesInput}
              onChange={(e) => setMinutesInput(e.target.value)}
              aria-label="Shutdown delay in minutes"
              style={{ width: 78, padding: '6px 8px', borderRadius: 6, border: '1px solid var(--border)', background: 'var(--bg-elevated)', color: 'var(--text-primary)' }}
            />
            <button
              className="btn btn-primary"
              disabled={shutdownBusy}
              onClick={() => void handleScheduleShutdown()}
            >
              Schedule
            </button>
            <button
              className="btn"
              disabled={shutdownBusy}
              onClick={() => void handleCancelShutdown()}
            >
              Cancel
            </button>
          </div>
        </div>
        {(scheduledForIso || shutdownMsg) && (
          <p className="stat-sub" style={{ marginTop: 10, color: scheduledForIso ? 'var(--caution)' : 'var(--text-secondary)' }}>
            {scheduledForIso
              ? `Shutdown scheduled for ${new Date(scheduledForIso).toLocaleTimeString()}. `
              : ''}
            {shutdownMsg ?? ''}
          </p>
        )}
      </div>
    </div>
  );
};
