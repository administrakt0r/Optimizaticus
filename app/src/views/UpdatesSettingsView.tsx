import React, { useState } from 'react';
import type { UpdateCheckResult } from '@core/types';
import { DocHelpButton } from '../components/FeatureGuideModal';
import { useOperation } from '../components/OperationModal';
import { UpdateCenter } from '../components/UpdateCenter';

export const UpdatesSettingsView: React.FC<{
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onNotify: (msg: string) => void;
}> = ({ theme, onToggleTheme, onNotify }) => {
  const { runWithModal } = useOperation();
  // Enterprise signed manifest fallback
  const [showEnterprise, setShowEnterprise] = useState(false);
  const [manifestUrl, setManifestUrl] = useState('');
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);

  // Purge
  const [purgePhrase, setPurgePhrase] = useState('');
  const [deleteBackups, setDeleteBackups] = useState(false);

  const handleCheckEnterprise = async () => {
    if (!manifestUrl.trim()) return;
    await runWithModal(
      {
        title: 'Verifying Signed Update Manifest',
        explanation: 'Fetching custom HTTPS manifest and validating its Ed25519 signature.',
      },
      async () => {
        const res = await window.optimizaticus.checkUpdates(manifestUrl.trim());
        setUpdateResult(res);
      },
    );
  };

  const handlePurge = async () => {
    if (purgePhrase !== 'PURGE OPTIMIZATICUS') return;
    const res = await window.optimizaticus.purgeSelf(deleteBackups);
    onNotify(res.message);
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Updates & Settings</h1>
          <p className="page-desc">
            Keep Optimizaticus current, choose how it looks, or remove it.
          </p>
        </div>
        <DocHelpButton docId="github-updates" />
      </div>

      <UpdateCenter onNotify={onNotify} />

      <div className="grid-2">
        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 15 }}>Appearance & Resource Policy</h3>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <div>
              <strong>Color Theme</strong>
              <div className="stat-sub">Current: {theme === 'dark' ? 'Dark Slate' : 'High-Contrast Light'}</div>
            </div>
            <button className="btn" onClick={onToggleTheme}>
              Switch to {theme === 'dark' ? 'Light' : 'Dark'}
            </button>
          </div>
          <div className="stat-sub">
            Background daemon: <strong>Disabled</strong> (exits completely with 0% CPU/RAM when closed).
          </div>
        </div>

        <div className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <h3 style={{ margin: 0, fontSize: 15 }}>Enterprise Signed Manifest (Ed25519)</h3>
            <button className="btn" onClick={() => setShowEnterprise((v) => !v)}>
              {showEnterprise ? 'Hide' : 'Configure'}
            </button>
          </div>
          <p className="stat-sub" style={{ marginTop: 6 }}>
            Optional for organizations hosting internal Ed25519-signed update manifests instead of the built-in updater.
          </p>
          {showEnterprise && (
            <div style={{ marginTop: 10 }}>
              <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                <input
                  className="input"
                  style={{ flex: 1 }}
                  placeholder="Manifest address"
                  value={manifestUrl}
                  onChange={(e) => setManifestUrl(e.target.value)}
                />
                <button className="btn btn-primary" disabled={!manifestUrl.trim()} onClick={() => void handleCheckEnterprise()}>
                  Verify
                </button>
              </div>
              {updateResult && <div className="console-box">{JSON.stringify(updateResult, null, 2)}</div>}
            </div>
          )}
        </div>
      </div>

      <div className="card" style={{ marginTop: 14, borderColor: 'rgba(239, 68, 68, 0.45)' }}>
        <h3 style={{ marginTop: 0, fontSize: 15, color: 'var(--risky)' }}>
          Danger Zone — Complete Self-Purge Uninstaller
        </h3>
        <p className="page-desc" style={{ marginBottom: 12 }}>
          Removes Optimizaticus application data, caches, logs, and desktop/Start Menu shortcuts completely from this machine.
        </p>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
          <input type="checkbox" checked={deleteBackups} onChange={(e) => setDeleteBackups(e.target.checked)} />
          Also permanently delete saved OS backup snapshots (otherwise you will choose a folder to export them first)
        </label>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <input
            className="input"
            style={{ width: 260 }}
            placeholder="Type PURGE OPTIMIZATICUS"
            value={purgePhrase}
            onChange={(e) => setPurgePhrase(e.target.value)}
          />
          <button
            className="btn btn-danger"
            disabled={purgePhrase !== 'PURGE OPTIMIZATICUS'}
            onClick={() => void handlePurge()}
          >
            Uninstall & Purge Optimizaticus
          </button>
        </div>
      </div>
    </div>
  );
};
