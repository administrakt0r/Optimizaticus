import React, { useEffect, useState } from 'react';
import { RefreshCw, ShieldAlert, Skull } from 'lucide-react';
import type { NetworkAuditReport } from '@core/security/networkAudit';
import type { ProcessInspectionItem } from '@core/security/processInspector';
import { DocHelpButton } from '../components/FeatureGuideModal';
import { useOperation } from '../components/OperationModal';
import { RiskBadge } from '../components/SharedComponents';

export const ProcessSecurityView: React.FC<{ onNotify: (msg: string) => void }> = ({ onNotify }) => {
  const { runWithModal } = useOperation();
  const [processes, setProcesses] = useState<ProcessInspectionItem[]>([]);
  const [networkReport, setNetworkReport] = useState<NetworkAuditReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<'all' | 'flagged' | 'risky'>('flagged');
  const [query, setQuery] = useState('');

  const scan = async () => {
    setLoading(true);
    try {
      const [rows, net] = await Promise.all([
        window.optimizaticus.listProcesses(),
        window.optimizaticus.auditNetwork(),
      ]);
      setProcesses(rows);
      setNetworkReport(net);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to inspect processes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void scan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const flaggedCount = processes.filter((p) => p.risk !== 'safe').length;
  const riskyCount = processes.filter((p) => p.risk === 'risky').length;

  const visible = processes.filter((p) => {
    if (filter === 'risky' && p.risk !== 'risky') return false;
    if (filter === 'flagged' && p.risk === 'safe') return false;
    if (query.trim()) {
      const q = query.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        p.commandLine.toLowerCase().includes(q) ||
        String(p.pid).includes(q)
      );
    }
    return true;
  });

  const handleKill = async (proc: ProcessInspectionItem, force: boolean) => {
    if (proc.protected) return;
    const confirmed = window.confirm(
      `${force ? 'Force-kill (SIGKILL)' : 'Terminate (SIGTERM)'} "${proc.name}" (PID ${proc.pid})?`,
    );
    if (!confirmed) return;
    const res = await window.optimizaticus.killProcess(proc.pid, force);
    onNotify(res.message);
    if (res.ok) void scan();
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Process Security Inspector</h1>
          <p className="page-desc">
            Inspects running processes for suspicious staging paths, deleted binaries, masquerading system names, encoded commands, cryptominer signatures, and resource spikes.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <DocHelpButton docId="process-network-security" />
          <button className="btn btn-primary" disabled={loading} onClick={() => void runWithModal({
            title: 'Scanning Running Processes & Network Ports',
            explanation: 'Analyzing active processes using local heuristics and auditing listening TCP/UDP network sockets.',
            safetyNote: 'Zero cloud uploads — all analysis runs locally.',
          }, scan)}>
            <RefreshCw size={14} className={loading ? 'spin-icon' : ''} />
            {loading ? 'Scanning...' : 'Scan Processes'}
          </button>
        </div>
      </div>

      <div className="grid-4">
        <div className="card">
          <div className="stat-label">Total Running</div>
          <div className="stat-value">{processes.length}</div>
        </div>
        <div className="card">
          <div className="stat-label">Flagged (Caution+)</div>
          <div className="stat-value" style={{ color: flaggedCount > 0 ? 'var(--caution)' : 'var(--safe)' }}>
            {flaggedCount}
          </div>
        </div>
        <div className="card">
          <div className="stat-label">High Risk</div>
          <div className="stat-value" style={{ color: riskyCount > 0 ? 'var(--risky)' : 'var(--safe)' }}>
            {riskyCount}
          </div>
        </div>
        <div className="card">
          <div className="stat-label">Detection Mode</div>
          <div className="stat-value" style={{ fontSize: 16 }}>Local Heuristics</div>
          <div className="stat-sub">Zero cloud uploads</div>
        </div>
      </div>

      <div className="toolbar">
        <input
          className="input"
          placeholder="Search process name, PID, or command line..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ minWidth: 280 }}
        />
        <select className="select" value={filter} onChange={(e) => setFilter(e.target.value as 'all' | 'flagged' | 'risky')}>
          <option value="flagged">Flagged Only (Caution & Risky)</option>
          <option value="risky">High Risk Only</option>
          <option value="all">All Processes</option>
        </select>
      </div>

      {visible.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', color: 'var(--text-secondary)', padding: 28 }}>
          <ShieldAlert size={24} style={{ opacity: 0.5, marginBottom: 8 }} />
          <div>{loading ? 'Analyzing active processes...' : 'No processes matched this filter.'}</div>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Risk</th>
                <th>PID</th>
                <th>Process</th>
                <th>CPU / RAM</th>
                <th>Findings</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {visible.slice(0, 150).map((proc) => (
                <tr key={proc.pid}>
                  <td>
                    <RiskBadge risk={proc.risk} />
                    <div className="stat-sub mono">Score {proc.score}</div>
                  </td>
                  <td className="mono">{proc.pid}</td>
                  <td>
                    <strong>{proc.name}</strong>
                    <div className="mono" style={{ color: 'var(--text-muted)', maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {proc.commandLine}
                    </div>
                  </td>
                  <td className="mono">
                    {proc.cpuPercent.toFixed(1)}% / {proc.memoryMb.toFixed(0)} MB
                  </td>
                  <td style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                    {proc.flags.length > 0 ? proc.flags.join(' · ') : 'Normal'}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        className="btn"
                        disabled={proc.protected}
                        onClick={() => void handleKill(proc, false)}
                      >
                        Stop
                      </button>
                      {proc.risk === 'risky' && (
                        <button
                          className="btn btn-danger"
                          disabled={proc.protected}
                          onClick={() => void handleKill(proc, true)}
                        >
                          <Skull size={12} /> Kill
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {networkReport && (
        <div style={{ marginTop: 24 }}>
          <h2 style={{ fontSize: 16, marginBottom: 8 }}>
            Network Port & Exposure Audit ({networkReport.totalListening} listening, Exposure Score {networkReport.exposureScore}/100)
          </h2>
          {networkReport.ports.length === 0 ? (
            <div className="card" style={{ color: 'var(--text-secondary)' }}>
              No listening ports detected (or required OS tool unavailable).
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Risk</th>
                    <th>Endpoint</th>
                    <th>Process</th>
                    <th>Finding & Remediation</th>
                  </tr>
                </thead>
                <tbody>
                  {networkReport.ports.slice(0, 60).map((port, idx) => (
                    <tr key={`${port.protocol}-${port.localAddress}-${port.port}-${idx}`}>
                      <td><RiskBadge risk={port.risk} /></td>
                      <td className="mono">{port.protocol.toUpperCase()} {port.localAddress}:{port.port}</td>
                      <td className="mono">{port.processName ? `${port.processName} (${port.pid ?? '?'})` : port.pid ? `PID ${port.pid}` : '—'}</td>
                      <td style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        <div>{port.reason}</div>
                        <div style={{ color: 'var(--text-muted)' }}>{port.remediation}</div>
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
