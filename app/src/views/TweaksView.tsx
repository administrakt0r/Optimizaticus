import React, { useMemo, useState } from 'react';
import type { DryRunChange, PresetId, RiskLevel, TweakState } from '@core/types';
import type { PresetDefinition } from '@core/catalog/presets';
import { DocHelpButton } from '../components/FeatureGuideModal';
import { useOperation } from '../components/OperationModal';
import { DryRunModal, RiskBadge } from '../components/SharedComponents';

export const TweaksView: React.FC<{
  tweaks: TweakState[];
  presets: PresetDefinition[];
  onRefresh: () => void;
  onApplied: (msg: string) => void;
}> = ({ tweaks, presets, onRefresh, onApplied }) => {
  const { runWithModal } = useOperation();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<string>('all');
  const [riskFilter, setRiskFilter] = useState<'all' | RiskLevel>('all');
  const [dryRunChanges, setDryRunChanges] = useState<DryRunChange[] | null>(null);
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tweaks.filter((t) => {
      if (category !== 'all' && t.category !== category) return false;
      if (riskFilter !== 'all' && t.risk !== riskFilter) return false;
      if (q && !t.title.toLowerCase().includes(q) && !t.summary.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [tweaks, search, category, riskFilter]);

  const toggle = (id: string) => {
    const next = new Set(selected);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const applyPresetSelection = (presetId: PresetId) => {
    const next = new Set<string>();
    for (const t of tweaks) {
      if (t.presets.includes(presetId) && t.supported) next.add(t.id);
    }
    setSelected(next);
  };

  const handleDryRun = async () => {
    if (selected.size === 0) return;
    const plan = await window.optimizaticus.dryRunTweaks([...selected]);
    setDryRunChanges(plan);
  };

  const handleConfirmApply = async () => {
    if (selected.size === 0) return;
    setBusy(true);
    try {
      await runWithModal(
        {
          title: `Applying ${selected.size} System Tweak(s)`,
          explanation:
            'Capturing an automatic baseline snapshot for rollback before applying your selected deterministic tweaks.',
          safetyNote: 'You can restore this snapshot anytime from Backups & Rollback.',
          initialStage: 'snapshot',
        },
        async () => {
          const res = await window.optimizaticus.applyTweaks([...selected]);
          const okCount = res.results.filter((r) => r.ok).length;
          setDryRunChanges(null);
          setSelected(new Set());
          onRefresh();
          onApplied(`Snapshot ${res.snapshotId} saved. Applied ${okCount}/${res.results.length} tweaks.`);
        },
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">System Tweaks & Presets</h1>
          <p className="page-desc">
            Deterministic, reversible optimizations with explicit risk disclosure and automatic pre-change snapshots.
          </p>
        </div>
        <DocHelpButton docId="system-tweaks" />
      </div>

      <div className="card" style={{ marginBottom: 14 }}>
        <div className="stat-label" style={{ marginBottom: 8 }}>Quick Enterprise Presets</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {presets.map((p) => (
            <button key={p.id} className="btn" title={p.description} onClick={() => applyPresetSelection(p.id)}>
              {p.name}
            </button>
          ))}
          {selected.size > 0 && (
            <button className="btn" onClick={() => setSelected(new Set())}>Clear Selection</button>
          )}
        </div>
      </div>

      <div className="toolbar">
        <input
          className="input"
          style={{ minWidth: 240 }}
          placeholder="Search tweaks..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="all">All Categories</option>
          <option value="performance">Performance</option>
          <option value="privacy">Privacy & Telemetry</option>
          <option value="power">Power & Battery</option>
          <option value="network">Network & DNS</option>
          <option value="ui">UI & Shell</option>
        </select>
        <select className="select" value={riskFilter} onChange={(e) => setRiskFilter(e.target.value as 'all' | RiskLevel)}>
          <option value="all">All Risk Tiers</option>
          <option value="safe">Safe Only</option>
          <option value="caution">Caution</option>
          <option value="risky">Risky / Advanced</option>
        </select>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th style={{ width: 38 }}>Sel</th>
              <th>Tweak & Technical Details</th>
              <th style={{ width: 110 }}>Risk</th>
              <th style={{ width: 140 }}>Current State</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((t) => (
              <tr key={t.id}>
                <td>
                  <input
                    type="checkbox"
                    disabled={!t.supported}
                    checked={selected.has(t.id)}
                    onChange={() => toggle(t.id)}
                  />
                </td>
                <td>
                  <div style={{ fontWeight: 600 }}>{t.title}</div>
                  <div style={{ color: 'var(--text-secondary)', fontSize: 12 }}>{t.summary}</div>
                  <div className="mono" style={{ color: 'var(--text-muted)', marginTop: 3 }}>{t.technicalDetails}</div>
                </td>
                <td><RiskBadge risk={t.risk} /></td>
                <td>
                  <span className="badge badge-protected">{t.applied ? 'Applied' : t.currentValue || 'Default'}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selected.size > 0 && (
        <div className="action-bar">
          <div>
            <strong>{selected.size}</strong> tweak(s) queued &middot; Pre-change backup snapshot enforced
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn" disabled={busy} onClick={handleDryRun}>
              Preview Dry-Run & Apply
            </button>
          </div>
        </div>
      )}

      {dryRunChanges && (
        <DryRunModal
          changes={dryRunChanges}
          onClose={() => setDryRunChanges(null)}
          onConfirmApply={handleConfirmApply}
        />
      )}
    </div>
  );
};
