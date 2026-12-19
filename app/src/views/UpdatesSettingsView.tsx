import React, { useState } from 'react';
import type { UpdateCheckResult } from '@core/types';

export const UpdatesSettingsView: React.FC<{
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onNotify: (msg: string) => void;
}> = ({ theme, onToggleTheme, onNotify }) => {
  const [manifestUrl, setManifestUrl] = useState('https://releases.optimizaticus.example/manifest.json');
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [checking, setChecking] = useState(false);

  const [purgePhrase, setPurgePhrase] = useState('');
  const [deleteBackups, setDeleteBackups] = useState(false);

  const handleCheckUpdate = async () => {
    setChecking(true);
    try {
      const res = await window.optimizaticus.checkUpdates(manifestUrl);
      setUpdateResult(res);
    } finally {
      setChecking(false);
    }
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
          <h1 className="page-title">Signed Updates, Settings & Self-Purge</h1>
          <p className="page-desc">
            Ed25519 signature-verified updates, appearance controls, and complete uninstallation purge.
          </p>
        </div>
      </div>

      <div className="grid-2">
        <div className="card">
          <h3 style={{ marginTop: 0, fontSize: 15 }}>Signed Release Update Checker</h3>
          <p className="page-desc" style={{ marginBottom: 10 }}>
            Checks an HTTPS manifest and verifies its Ed25519 signature before allowing any update download.
          </p>
          <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
            <input
              className="input"
              style={{ flex: 1 }}
              value={manifestUrl}
              onChange={(e) => setManifestUrl(e.target.value)}
            />
            <button className="btn btn-primary" disabled={checking} onClick={handleCheckUpdate}>
              {checking ? 'Verifying...' : 'Check Signed Update'}
            </button>
          </div>
          {updateResult && (
            <div className="console-box">
              {JSON.stringify(updateResult, null, 2)}
            </div>
          )}
        </div>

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
            onClick={handlePurge}
          >
            Uninstall & Purge Optimizaticus
          </button>
        </div>
      </div>
    </div>
  );
};
