import React, { useMemo, useState } from 'react';
import type { ServiceItem, StartupItem } from '@core/types';
import { DocHelpButton } from '../components/FeatureGuideModal';
import { RiskBadge } from '../components/SharedComponents';

export const StartupServicesView: React.FC<{
  startupItems: StartupItem[];
  services: ServiceItem[];
  onRefresh: () => void;
  onNotify: (msg: string) => void;
}> = ({ startupItems, services, onRefresh, onNotify }) => {
  const [subTab, setSubTab] = useState<'startup' | 'services'>('startup');
  const [search, setSearch] = useState('');
  const [selectedStartupIds, setSelectedStartupIds] = useState<Set<string>>(new Set());

  const filteredStartup = useMemo(() => {
    const q = search.trim().toLowerCase();
    return startupItems.filter((s) => !q || s.name.toLowerCase().includes(q) || s.command.toLowerCase().includes(q));
  }, [startupItems, search]);

  const filteredServices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return services.filter((s) => !q || s.name.toLowerCase().includes(q) || s.displayName.toLowerCase().includes(q));
  }, [services, search]);

  const toggleStartup = async (item: StartupItem) => {
    const res = await window.optimizaticus.toggleStartup(item, !item.enabled);
    onNotify(res.message);
    onRefresh();
  };

  const bulkSetStartup = async (enabled: boolean) => {
    const targets = startupItems.filter((s) => selectedStartupIds.has(s.id) && !s.protected);
    for (const t of targets) {
      await window.optimizaticus.toggleStartup(t, enabled);
    }
    setSelectedStartupIds(new Set());
    onNotify(`${enabled ? 'Enabled' : 'Disabled'} ${targets.length} autostart app(s) with backup.`);
    onRefresh();
  };

  const handleServiceAction = async (name: string, action: 'start' | 'stop' | 'enable' | 'disable') => {
    const res = await window.optimizaticus.serviceAction(name, action);
    onNotify(res.message);
    onRefresh();
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Autostart Apps & System Services</h1>
          <p className="page-desc">
            Select and toggle login autostart entries or inspect system services with protected OS locks.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <DocHelpButton docId="startup-services" />
          <button className={`btn ${subTab === 'startup' ? 'btn-primary' : ''}`} onClick={() => setSubTab('startup')}>
            Autostart Apps ({startupItems.length})
          </button>
          <button className={`btn ${subTab === 'services' ? 'btn-primary' : ''}`} onClick={() => setSubTab('services')}>
            System Services ({services.length})
          </button>
        </div>
      </div>

      <div className="toolbar">
        <input
          className="input"
          style={{ minWidth: 260 }}
          placeholder={subTab === 'startup' ? 'Search autostart apps or commands...' : 'Search services...'}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {subTab === 'startup' && selectedStartupIds.size > 0 && (
          <>
            <button className="btn" onClick={() => bulkSetStartup(false)}>Disable Selected ({selectedStartupIds.size})</button>
            <button className="btn" onClick={() => bulkSetStartup(true)}>Enable Selected ({selectedStartupIds.size})</button>
          </>
        )}
      </div>

      {subTab === 'startup' ? (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th style={{ width: 38 }}>Sel</th>
                <th>Name & Command</th>
                <th>Source</th>
                <th>Status</th>
                <th style={{ width: 140 }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {filteredStartup.map((item) => (
                <tr key={item.id}>
                  <td>
                    <input
                      type="checkbox"
                      disabled={item.protected}
                      checked={selectedStartupIds.has(item.id)}
                      onChange={() => {
                        const next = new Set(selectedStartupIds);
                        if (next.has(item.id)) next.delete(item.id);
                        else next.add(item.id);
                        setSelectedStartupIds(next);
                      }}
                    />
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{item.name}</div>
                    <div className="mono" style={{ color: 'var(--text-muted)' }}>{item.command}</div>
                  </td>
                  <td className="mono">{item.source}</td>
                  <td>
                    <span className={`badge ${item.enabled ? 'badge-safe' : 'badge-protected'}`}>
                      {item.enabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </td>
                  <td>
                    <button className="btn" disabled={item.protected} onClick={() => toggleStartup(item)}>
                      {item.protected ? 'Protected' : item.enabled ? 'Disable' : 'Enable'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Service</th>
                <th>State</th>
                <th>Startup</th>
                <th>Risk</th>
                <th style={{ width: 200 }}>Controls</th>
              </tr>
            </thead>
            <tbody>
              {filteredServices.slice(0, 150).map((svc) => (
                <tr key={svc.name}>
                  <td>
                    <div style={{ fontWeight: 600 }}>{svc.displayName}</div>
                    <div className="mono" style={{ color: 'var(--text-muted)' }}>{svc.name}</div>
                  </td>
                  <td>
                    <span className={`badge ${svc.state === 'running' ? 'badge-safe' : 'badge-protected'}`}>
                      {svc.state}
                    </span>
                  </td>
                  <td className="mono">{svc.startupType}</td>
                  <td><RiskBadge risk={svc.protected ? 'protected' : svc.risk} /></td>
                  <td style={{ display: 'flex', gap: 6 }}>
                    <button
                      className="btn"
                      disabled={svc.protected && svc.state === 'running'}
                      onClick={() => handleServiceAction(svc.name, svc.state === 'running' ? 'stop' : 'start')}
                    >
                      {svc.state === 'running' ? 'Stop' : 'Start'}
                    </button>
                    <button
                      className="btn"
                      disabled={svc.protected}
                      onClick={() => handleServiceAction(svc.name, svc.startupType === 'disabled' ? 'enable' : 'disable')}
                    >
                      {svc.startupType === 'disabled' ? 'Enable' : 'Disable'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
