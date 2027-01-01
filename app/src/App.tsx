import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  ArchiveRestore,
  BookOpen,
  Download,
  FileCheck2,
  HardDrive,
  HardDriveDownload,
  Moon,
  Power,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Sun,
  Trash2,
} from 'lucide-react';
import type {
  AuditEntry,
  CleanupTarget,
  ExecutionProgressEvent,
  ServiceItem,
  SnapshotRecord,
  SoftwareItem,
  StartupItem,
  SystemTelemetry,
  TweakState,
} from '@core/types';
import type { PresetDefinition } from '@core/catalog/presets';
import { OverviewView } from './views/OverviewView';
import { TweaksView } from './views/TweaksView';
import { UninstallerView } from './views/UninstallerView';
import { StartupServicesView } from './views/StartupServicesView';
import { RepairCleanerView } from './views/RepairCleanerView';
import { AuditComplianceView, BackupsView } from './views/BackupsAuditView';
import { UpdatesSettingsView } from './views/UpdatesSettingsView';
import { ProcessSecurityView } from './views/ProcessSecurityView';
import { DriversUpdatesView } from './views/DriversUpdatesView';
import { SystemToolsView } from './views/SystemToolsView';
import { DocsView } from './views/DocsView';
import { DocsProvider } from './components/FeatureGuideModal';
import { OperationProvider } from './components/OperationModal';
import { BusyBar, Loading } from './components/BusyBar';

type TabId =
  | 'overview'
  | 'security'
  | 'updates'
  | 'tools'
  | 'tweaks'
  | 'uninstaller'
  | 'startup'
  | 'repair'
  | 'backups'
  | 'audit'
  | 'docs'
  | 'settings';

export const App: React.FC = () => {
  const [tab, setTab] = useState<TabId>('overview');
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('optimizaticus-theme');
      return saved === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });
  const [toast, setToast] = useState<string | null>(null);
  const [progress, setProgress] = useState<ExecutionProgressEvent | null>(null);
  const [appVersion, setAppVersion] = useState('1.1.0');

  const [telemetry, setTelemetry] = useState<SystemTelemetry | null>(null);
  const [tweaks, setTweaks] = useState<TweakState[]>([]);
  const [presets, setPresets] = useState<PresetDefinition[]>([]);
  const [software, setSoftware] = useState<SoftwareItem[]>([]);
  const [softwareLoading, setSoftwareLoading] = useState(false);
  const [startupItems, setStartupItems] = useState<StartupItem[]>([]);
  const [services, setServices] = useState<ServiceItem[]>([]);
  const [cleanupTargets, setCleanupTargets] = useState<CleanupTarget[]>([]);
  const [snapshots, setSnapshots] = useState<SnapshotRecord[]>([]);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [loadingTab, setLoadingTab] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((prev) => (prev === msg ? null : prev)), 5000);
  }, []);

  const loadOverview = useCallback(async () => {
    const [tel, tw, pr] = await Promise.all([
      window.optimizaticus.getTelemetry(),
      window.optimizaticus.listTweaks(),
      window.optimizaticus.listPresets(),
    ]);
    setTelemetry(tel);
    setTweaks(tw);
    setPresets(pr);
  }, []);

  const loadSoftware = useCallback(async () => {
    setSoftwareLoading(true);
    try {
      setSoftware(await window.optimizaticus.listSoftware());
    } finally {
      setSoftwareLoading(false);
    }
  }, []);

  const loadStartupAndServices = useCallback(async () => {
    const [st, sv] = await Promise.all([
      window.optimizaticus.listStartup(),
      window.optimizaticus.listServices(),
    ]);
    setStartupItems(st);
    setServices(sv);
  }, []);

  const loadCleanup = useCallback(async () => {
    setCleanupTargets(await window.optimizaticus.scanCleanup());
  }, []);

  const loadSnapshots = useCallback(async () => {
    setSnapshots(await window.optimizaticus.listSnapshots());
  }, []);

  const loadAudit = useCallback(async () => {
    setAuditEntries(await window.optimizaticus.listAudit());
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('optimizaticus-theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    void loadOverview();
    void window.optimizaticus.getAppVersion?.().then((v) => v && setAppVersion(v)).catch(() => undefined);
    const unsub = window.optimizaticus.onProgress((evt) => {
      setProgress(evt);
      if (evt.stage === 'completed' || evt.stage === 'failed') {
        setTimeout(() => setProgress(null), 3000);
      }
    });
    return unsub;
  }, [loadOverview]);

  // Low-resource visibility-aware telemetry: only polls when Overview is active and window visible
  useEffect(() => {
    if (tab !== 'overview') return;
    const timer = setInterval(() => {
      if (!document.hidden) {
        void window.optimizaticus.getTelemetry().then(setTelemetry);
      }
    }, 8000);
    return () => clearInterval(timer);
  }, [tab]);

  // On-demand tab data loading (never scans everything on startup)
  useEffect(() => {
    const track = (id: TabId, load: () => Promise<void>) => {
      setLoadingTab(id);
      void load()
        .catch((err: unknown) => notify(err instanceof Error ? err.message : 'Loading failed.'))
        .finally(() => setLoadingTab((current) => (current === id ? null : current)));
    };
    if (tab === 'uninstaller' && software.length === 0) track(tab, loadSoftware);
    if (tab === 'startup' && startupItems.length === 0) track(tab, loadStartupAndServices);
    if (tab === 'repair' && cleanupTargets.length === 0) track(tab, loadCleanup);
    if (tab === 'backups') track(tab, loadSnapshots);
    if (tab === 'audit') track(tab, loadAudit);
  }, [notify, tab, software.length, startupItems.length, cleanupTargets.length, loadSoftware, loadStartupAndServices, loadCleanup, loadSnapshots, loadAudit]);

  const navItems: Array<{ id: TabId; label: string; icon: React.ReactNode }> = [
    { id: 'overview', label: 'Overview & Boost', icon: <Activity size={16} /> },
    { id: 'security', label: 'Process Inspector', icon: <ShieldAlert size={16} /> },
    { id: 'updates', label: 'Health, Drivers & Apps', icon: <Download size={16} /> },
    { id: 'tools', label: 'Disk, Wipe & Browser', icon: <HardDrive size={16} /> },
    { id: 'tweaks', label: 'System Tweaks', icon: <SlidersHorizontal size={16} /> },
    { id: 'uninstaller', label: 'Bulk Uninstaller', icon: <Trash2 size={16} /> },
    { id: 'startup', label: 'Startup & Services', icon: <Power size={16} /> },
    { id: 'repair', label: 'Storage & Caches', icon: <HardDriveDownload size={16} /> },
    { id: 'backups', label: 'Backups & Rollback', icon: <ArchiveRestore size={16} /> },
    { id: 'audit', label: 'Audit & Compliance', icon: <FileCheck2 size={16} /> },
    { id: 'docs', label: 'Docs & Guides', icon: <BookOpen size={16} /> },
    { id: 'settings', label: 'Updates & Settings', icon: <Settings size={16} /> },
  ];

  return (
    <DocsProvider>
      <BusyBar />
      <OperationProvider>
        <div className="app-shell">
          <aside className="sidebar">
            <div className="brand-header">
              <div className="brand-mark">OP</div>
              <div>
                <div className="brand-title">Optimizaticus</div>
                <div className="brand-sub">Enterprise Optimizer v{appVersion}</div>
              </div>
            </div>

        {navItems.map((item) => (
          <button
            key={item.id}
            className={`nav-btn ${tab === item.id ? 'active' : ''}`}
            onClick={() => setTab(item.id)}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}

        <div className="sidebar-footer">
          <div className="stat-sub">
            OS: <strong>{telemetry?.platform === 'win32' ? 'Windows' : 'Linux'}</strong>
          </div>
          <div className="stat-sub">
            Mode: <strong>{telemetry?.isAdmin ? 'Admin' : 'Standard User'}</strong>
          </div>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="mono" style={{ color: 'var(--text-secondary)' }}>
            {progress ? `${progress.message} (${progress.progress}%)` : 'Ready · Zero background daemon'}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {toast && (
              <div className="badge badge-safe" style={{ textTransform: 'none', fontFamily: 'var(--sans)' }}>
                {toast}
              </div>
            )}
            <button
              className="btn"
              onClick={() => setTab('docs')}
              title="Open Feature Documentation & Guides"
            >
              <BookOpen size={14} />
              <span>Docs</span>
            </button>
            <button
              className="btn"
              onClick={() => setTab('settings')}
              title="Check for Optimizaticus updates"
            >
              <Download size={14} />
              <span>v{appVersion}</span>
            </button>
            <button
              className="btn"
              onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              title={theme === 'dark' ? 'Switch to Light mode' : 'Switch to Dark mode'}
              aria-label="Toggle color theme"
            >
              {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </header>

        <div className="content-scroll">
          {loadingTab === tab && tab !== 'uninstaller' && <Loading label="Scanning your system…" />}
          {tab === 'overview' && (
            <OverviewView
              telemetry={telemetry}
              onNavigate={(t) => setTab(t as TabId)}
              onRefreshOverview={loadOverview}
              onNotify={notify}
            />
          )}
          {tab === 'security' && <ProcessSecurityView onNotify={notify} />}
          {tab === 'updates' && (
            <DriversUpdatesView onNavigate={(t) => setTab(t as TabId)} onNotify={notify} />
          )}
          {tab === 'tools' && <SystemToolsView onNotify={notify} />}
          {tab === 'tweaks' && (
            <TweaksView tweaks={tweaks} presets={presets} onRefresh={loadOverview} onApplied={notify} />
          )}
          {tab === 'uninstaller' && (
            <UninstallerView software={software} loading={softwareLoading} onRefresh={loadSoftware} onNotify={notify} />
          )}
          {tab === 'startup' && (
            <StartupServicesView
              startupItems={startupItems}
              services={services}
              onRefresh={loadStartupAndServices}
              onNotify={notify}
            />
          )}
          {tab === 'repair' && (
            <RepairCleanerView
              platform={telemetry?.platform ?? 'linux'}
              targets={cleanupTargets}
              onRefresh={loadCleanup}
              onNotify={notify}
            />
          )}
          {tab === 'backups' && (
            <BackupsView snapshots={snapshots} onRefresh={loadSnapshots} onNotify={notify} />
          )}
          {tab === 'audit' && (
            <AuditComplianceView entries={auditEntries} onRefresh={loadAudit} onNotify={notify} />
          )}
          {tab === 'docs' && <DocsView />}
          {tab === 'settings' && (
            <UpdatesSettingsView
              theme={theme}
              onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
              onNotify={notify}
            />
          )}
        </div>
      </main>
    </div>
      </OperationProvider>
    </DocsProvider>
  );
};
