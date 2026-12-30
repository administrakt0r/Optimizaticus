import React, { useState } from 'react';
import { Cpu, Download, HeartPulse, RefreshCw } from 'lucide-react';
import type { HealthCheckReport } from '@core/health/healthCheck';
import type { DriverItem, DriverScanResult } from '@core/updates/driverUpdater';
import type { SoftwareUpdateItem, SoftwareUpdateScanResult } from '@core/updates/softwareUpdater';
import { DocHelpButton } from '../components/FeatureGuideModal';
import { useOperation } from '../components/OperationModal';
import { RiskBadge } from '../components/SharedComponents';

export const DriversUpdatesView: React.FC<{
  onNavigate: (tab: string) => void;
  onNotify: (msg: string) => void;
}> = ({ onNavigate, onNotify }) => {
  const { runWithModal } = useOperation();
  const [subTab, setSubTab] = useState<'health' | 'software' | 'drivers'>('health');
  const [health, setHealth] = useState<HealthCheckReport | null>(null);
  const [swScan, setSwScan] = useState<SoftwareUpdateScanResult | null>(null);
  const [drvScan, setDrvScan] = useState<DriverScanResult | null>(null);
  const [busy, setBusy] = useState(false);

  const runHealth = async () => {
    setBusy(true);
    try {
      await runWithModal(
        {
          title: 'Running Full PC Health Check',
          explanation: 'Evaluating performance, storage, suspicious processes, outdated software, and driver/firmware status.',
          safetyNote: '100% read-only diagnostic check.',
        },
        async () => {
          const report = await window.optimizaticus.runFullHealthCheck();
          setHealth(report);
        },
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Health check failed.');
    } finally {
      setBusy(false);
    }
  };

  const scanSoftware = async () => {
    setBusy(true);
    try {
      await runWithModal(
        {
          title: 'Checking Software Updates',
          explanation: 'Querying configured OS package managers for available application upgrades.',
        },
        async () => {
          setSwScan(await window.optimizaticus.scanSoftwareUpdates());
        },
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Software update scan failed.');
    } finally {
      setBusy(false);
    }
  };

  const scanDrivers = async () => {
    setBusy(true);
    try {
      await runWithModal(
        {
          title: 'Scanning Drivers & Firmware',
          explanation: 'Checking hardware devices and firmware metadata for available vendor updates.',
        },
        async () => {
          setDrvScan(await window.optimizaticus.scanDrivers());
        },
      );
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Driver scan failed.');
    } finally {
      setBusy(false);
    }
  };

  const updateApp = async (item: SoftwareUpdateItem) => {
    setBusy(true);
    try {
      const res = await window.optimizaticus.applySoftwareUpdate(item);
      onNotify(res.message);
      if (res.ok) await scanSoftware();
    } finally {
      setBusy(false);
    }
  };

  const updateDriver = async (item: DriverItem) => {
    setBusy(true);
    try {
      const res = await window.optimizaticus.installDriver(item);
      onNotify(res.message);
      if (res.ok) await scanDrivers();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Health Check, Drivers & Updates</h1>
          <p className="page-desc">
            Analyze overall PC health, update installed software, and check hardware drivers & firmware safely.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <DocHelpButton docId="drivers-software-updates" />
          <button className={`btn ${subTab === 'health' ? 'btn-primary' : ''}`} onClick={() => setSubTab('health')}>
            <HeartPulse size={14} /> Full Health Check
          </button>
          <button className={`btn ${subTab === 'software' ? 'btn-primary' : ''}`} onClick={() => setSubTab('software')}>
            <Download size={14} /> Software Updater
          </button>
          <button className={`btn ${subTab === 'drivers' ? 'btn-primary' : ''}`} onClick={() => setSubTab('drivers')}>
            <Cpu size={14} /> Driver Updater
          </button>
        </div>
      </div>

      {subTab === 'health' && (
        <div>
          <div className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <div>
              <h3 style={{ margin: 0 }}>Full PC Health Check</h3>
              <p className="stat-sub">
                {health ? health.summary : 'Scans performance, storage, security processes, software updates, and drivers.'}
              </p>
            </div>
            <button className="btn btn-primary" disabled={busy} onClick={() => void runHealth()}>
              <RefreshCw size={14} className={busy ? 'spin-icon' : ''} />
              {busy ? 'Analyzing...' : 'Run Full Health Check'}
            </button>
          </div>

          {health && (
            <>
              <div className="grid-4">
                <div className="card">
                  <div className="stat-label">Health Score</div>
                  <div className="stat-value" style={{ color: health.score >= 80 ? 'var(--safe)' : health.score >= 60 ? 'var(--caution)' : 'var(--risky)' }}>
                    {health.score} / 100
                  </div>
                </div>
                <div className="card">
                  <div className="stat-label">Grade</div>
                  <div className="stat-value">{health.grade}</div>
                </div>
                <div className="card">
                  <div className="stat-label">Issues Found</div>
                  <div className="stat-value">{health.issues.length}</div>
                </div>
                <div className="card">
                  <div className="stat-label">Last Checked</div>
                  <div className="stat-sub mono">{new Date(health.checkedAtIso).toLocaleTimeString()}</div>
                </div>
              </div>

              {health.issues.length > 0 && (
                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Severity</th>
                        <th>Category</th>
                        <th>Issue</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {health.issues.map((issue) => (
                        <tr key={issue.id}>
                          <td><RiskBadge risk={issue.risk} /></td>
                          <td className="mono">{issue.category}</td>
                          <td>
                            <strong>{issue.title}</strong>
                            <div className="stat-sub">{issue.detail}</div>
                          </td>
                          <td>
                            {issue.fixAction === 'open_processes' && (
                              <button className="btn" onClick={() => onNavigate('security')}>Open Inspector</button>
                            )}
                            {issue.fixAction === 'open_updates' && (
                              <button className="btn" onClick={() => { setSubTab('software'); void scanSoftware(); }}>View Updates</button>
                            )}
                            {issue.fixAction === 'open_drivers' && (
                              <button className="btn" onClick={() => { setSubTab('drivers'); void scanDrivers(); }}>View Drivers</button>
                            )}
                            {issue.fixAction === 'run_cleanup' && (
                              <button className="btn" onClick={() => onNavigate('repair')}>Open Cleaner</button>
                            )}
                            {issue.fixAction === 'apply_safe_tweaks' && (
                              <button className="btn btn-primary" onClick={() => onNavigate('tweaks')}>Open Tweaks</button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {subTab === 'software' && (
        <div>
          <div className="toolbar">
            <button className="btn btn-primary" disabled={busy} onClick={() => void scanSoftware()}>
              <RefreshCw size={14} className={busy ? 'spin-icon' : ''} />
              {busy ? 'Checking...' : 'Check Software Updates'}
            </button>
            {swScan && (
              <span className="stat-sub">
                Sources: {swScan.sourcesChecked.join(', ') || 'none'} &middot; {swScan.items.length} update(s)
              </span>
            )}
          </div>
          {swScan?.notes.map((n, i) => <div key={i} className="alert-banner alert-caution">{n}</div>)}
          {swScan && swScan.items.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Risk</th><th>Source</th><th>Application</th><th>Version</th><th>Action</th></tr>
                </thead>
                <tbody>
                  {swScan.items.map((item) => (
                    <tr key={item.id}>
                      <td><RiskBadge risk={item.risk} /></td>
                      <td className="mono">{item.source}</td>
                      <td><strong>{item.name}</strong><div className="mono stat-sub">{item.packageId}</div></td>
                      <td className="mono">{item.currentVersion} → {item.availableVersion}</td>
                      <td>
                        <button className="btn btn-primary" disabled={busy} onClick={() => void updateApp(item)}>
                          Update
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {swScan && swScan.items.length === 0 && (
            <div className="card">All scanned software packages appear up to date.</div>
          )}
        </div>
      )}

      {subTab === 'drivers' && (
        <div>
          <div className="toolbar">
            <button className="btn btn-primary" disabled={busy} onClick={() => void scanDrivers()}>
              <RefreshCw size={14} className={busy ? 'spin-icon' : ''} />
              {busy ? 'Scanning Hardware...' : 'Scan Drivers & Firmware'}
            </button>
            {drvScan && (
              <span className="stat-sub">{drvScan.items.length} device(s), {drvScan.updateCount} requiring attention</span>
            )}
          </div>
          {drvScan?.notes.map((n, i) => <div key={i} className="alert-banner alert-caution">{n}</div>)}
          {drvScan && drvScan.items.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Risk</th><th>Device</th><th>Source</th><th>Version</th><th>Status / Action</th></tr>
                </thead>
                <tbody>
                  {drvScan.items.map((item) => (
                    <tr key={item.id}>
                      <td><RiskBadge risk={item.risk} /></td>
                      <td><strong>{item.device}</strong><div className="stat-sub">{item.vendor}</div></td>
                      <td className="mono">{item.source}</td>
                      <td className="mono">{item.currentVersion}{item.availableVersion ? ` → ${item.availableVersion}` : ''}</td>
                      <td>
                        {item.status === 'update_available' ? (
                          <button className="btn btn-primary" disabled={busy} onClick={() => void updateDriver(item)}>
                            Install Update
                          </button>
                        ) : (
                          <span className="mono stat-sub">{item.status}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
