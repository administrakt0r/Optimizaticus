import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FolderOpen,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { GITHUB_REPO_URL } from '@core/docs/featureDocs';
import type { GitHubUpdateCheckResult, UpdateCheckResult, UpdateDownloadResult } from '@core/types';
import { DocHelpButton } from '../components/FeatureGuideModal';
import { useOperation } from '../components/OperationModal';
import { formatBytes } from '../components/SharedComponents';

export const UpdatesSettingsView: React.FC<{
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onNotify: (msg: string) => void;
}> = ({ theme, onToggleTheme, onNotify }) => {
  const { runWithModal } = useOperation();
  const [appVersion, setAppVersion] = useState<string>('1.1.0');
  const [includePrerelease, setIncludePrerelease] = useState(false);
  const [ghResult, setGhResult] = useState<GitHubUpdateCheckResult | null>(null);
  const [downloadResult, setDownloadResult] = useState<UpdateDownloadResult | null>(null);

  // Enterprise signed manifest fallback
  const [showEnterprise, setShowEnterprise] = useState(false);
  const [manifestUrl, setManifestUrl] = useState('');
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);

  // Purge
  const [purgePhrase, setPurgePhrase] = useState('');
  const [deleteBackups, setDeleteBackups] = useState(false);

  useEffect(() => {
    void window.optimizaticus.getAppVersion().then(setAppVersion).catch(() => undefined);
  }, []);

  const handleCheckGitHub = async () => {
    setDownloadResult(null);
    await runWithModal(
      {
        title: 'Checking Public GitHub Releases',
        explanation:
          'Connecting securely from Electron’s main process (TLS 1.2+) to the public administrakt0r/Optimizaticus GitHub repository to check for newer releases and SHA-256 checksums.',
        safetyNote: 'The renderer keeps strict connect-src \'none\'. All requests stay on official GitHub hosts.',
        taskIdPrefix: 'update-check',
      },
      async () => {
        const res = await window.optimizaticus.checkGitHubUpdates('administrakt0r/Optimizaticus', includePrerelease);
        setGhResult(res);
        if (res.error) onNotify(res.error);
        else if (res.updateAvailable) onNotify(`New version v${res.latestVersion} is available!`);
        else onNotify(`You are up to date (v${res.currentVersion}).`);
      },
    );
  };

  const handleDownloadAsset = async (downloadUrl: string, fileName: string, expectedSha256?: string) => {
    await runWithModal(
      {
        title: `Downloading ${fileName}`,
        explanation:
          'Streaming the official release asset from GitHub into Downloads/Optimizaticus-Updates and computing its live SHA-256 digest before saving.',
        safetyNote: 'If the SHA-256 digest mismatches, the partial download is immediately deleted.',
        taskIdPrefix: 'update-download',
      },
      async () => {
        const res = await window.optimizaticus.downloadGitHubUpdate(downloadUrl, fileName, expectedSha256);
        setDownloadResult(res);
        onNotify(res.message);
      },
    );
  };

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
          <h1 className="page-title">App Updates, Settings & Self-Purge</h1>
          <p className="page-desc">
            Check and download official releases directly from the public GitHub repository with SHA-256 verification.
          </p>
        </div>
        <DocHelpButton docId="github-updates" />
      </div>

      {/* Primary Public GitHub Releases Updater */}
      <div className="card" style={{ marginBottom: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h3 style={{ margin: 0, fontSize: 16 }}>GitHub Releases Auto-Update Check</h3>
              <span className="badge badge-accent">Installed: v{appVersion}</span>
            </div>
            <p className="stat-sub" style={{ margin: '6px 0 0' }}>
              Source repository: <span className="mono">{GITHUB_REPO_URL}</span>
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              className="btn btn-secondary"
              onClick={() => void window.optimizaticus.openDocUrl(`${GITHUB_REPO_URL}/releases`)}
            >
              <ExternalLink size={14} /> Open GitHub Releases
            </button>
            <button className="btn btn-primary" onClick={() => void handleCheckGitHub()}>
              <RefreshCw size={14} /> Check for Updates
            </button>
          </div>
        </div>

        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginTop: 10, fontSize: 13 }}>
          <input
            type="checkbox"
            checked={includePrerelease}
            onChange={(e) => setIncludePrerelease(e.target.checked)}
          />
          Include pre-release / beta builds
        </label>

        {ghResult && (
          <div style={{ marginTop: 14 }}>
            {ghResult.error ? (
              <div className="alert-banner alert-caution">{ghResult.error}</div>
            ) : ghResult.updateAvailable ? (
              <div className="alert-banner" style={{ background: 'var(--accent-soft)', borderColor: 'var(--accent)' }}>
                <Download size={16} style={{ flexShrink: 0, color: 'var(--accent)' }} />
                <span>
                  <strong>Update available: v{ghResult.latestVersion}</strong> (you are running v{ghResult.currentVersion}).
                  {ghResult.publishedAt ? ` Published ${new Date(ghResult.publishedAt).toLocaleDateString()}.` : ''}
                </span>
              </div>
            ) : (
              <div className="alert-banner" style={{ background: 'var(--safe-soft)', borderColor: 'var(--safe)' }}>
                <CheckCircle2 size={16} style={{ flexShrink: 0, color: 'var(--safe)' }} />
                <span>
                  You are running the latest release (<strong>v{ghResult.latestVersion}</strong>).
                </span>
              </div>
            )}

            {ghResult.recommendedAsset && (
              <div className="sub-card" style={{ marginTop: 12 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <div style={{ fontWeight: 600 }}>Recommended Download: {ghResult.recommendedAsset.name}</div>
                    <div className="mono stat-sub">
                      Size: {formatBytes(ghResult.recommendedAsset.sizeBytes)}
                      {ghResult.recommendedAsset.sha256
                        ? ` · SHA-256: ${ghResult.recommendedAsset.sha256.slice(0, 16)}…`
                        : ' · SHA-256 digest unavailable'}
                    </div>
                  </div>
                  <button
                    className="btn btn-primary"
                    onClick={() =>
                      void handleDownloadAsset(
                        ghResult.recommendedAsset!.downloadUrl,
                        ghResult.recommendedAsset!.name,
                        ghResult.recommendedAsset!.sha256,
                      )
                    }
                  >
                    <Download size={14} /> Download & Verify
                  </button>
                </div>
              </div>
            )}

            {downloadResult && (
              <div
                className="sub-card"
                style={{
                  marginTop: 10,
                  borderColor: downloadResult.ok ? 'var(--safe)' : 'var(--risky)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                      <ShieldCheck size={15} style={{ color: downloadResult.ok ? 'var(--safe)' : 'var(--risky)' }} />
                      <span>{downloadResult.message}</span>
                    </div>
                    {downloadResult.filePath && <div className="mono stat-sub">{downloadResult.filePath}</div>}
                    {downloadResult.sha256 && <div className="mono stat-sub">SHA-256: {downloadResult.sha256}</div>}
                  </div>
                  {downloadResult.ok && downloadResult.filePath && (
                    <button
                      className="btn"
                      onClick={() => void window.optimizaticus.revealInFolder(downloadResult.filePath!)}
                    >
                      <FolderOpen size={14} /> Show in Folder
                    </button>
                  )}
                </div>
              </div>
            )}

            {ghResult.releaseNotes && (
              <div style={{ marginTop: 12 }}>
                <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>Release Notes ({ghResult.releaseName})</div>
                <div className="console-box" style={{ maxHeight: 200 }}>{ghResult.releaseNotes}</div>
              </div>
            )}

            {ghResult.assets.length > 0 && (
              <div style={{ marginTop: 12 }}>
                <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>All Release Assets</div>
                <div className="table-wrap">
                  <table>
                    <thead><tr><th>Asset</th><th>Size</th><th>Checksum</th><th>Action</th></tr></thead>
                    <tbody>
                      {ghResult.assets.map((a) => (
                        <tr key={a.name}>
                          <td className="mono">{a.name}</td>
                          <td className="mono">{formatBytes(a.sizeBytes)}</td>
                          <td className="mono stat-sub">{a.sha256 ? `${a.sha256.slice(0, 12)}…` : '—'}</td>
                          <td>
                            <button
                              className="btn"
                              onClick={() => void handleDownloadAsset(a.downloadUrl, a.name, a.sha256)}
                            >
                              <Download size={12} /> Download
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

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
            Optional for organizations hosting internal Ed25519-signed update manifests instead of GitHub Releases.
          </p>
          {showEnterprise && (
            <div style={{ marginTop: 10 }}>
              <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                <input
                  className="input"
                  style={{ flex: 1 }}
                  placeholder="https://internal.example.com/manifest.json"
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
