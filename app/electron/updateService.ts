import { app, BrowserWindow, Notification } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { UpdateState } from '../core/types';
import { applySource, checkSource } from '../core/updates/selfUpdater';
import { checkGitHubReleaseUpdate } from './updater';

const CHECK_EVERY_MS = 4 * 60 * 60_000;
const appDir = path.resolve(__dirname, '../..');
const root = path.dirname(appDir);
const isSource = !app.isPackaged && fs.existsSync(path.join(root, '.git'));

export function appVersion(): string {
  try {
    return (JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf8')) as { version: string }).version;
  } catch {
    return app.getVersion();
  }
}

const prefsFile = (): string => path.join(app.getPath('userData'), 'update-settings.json');

function loadPrefs(): { autoCheck: boolean; autoInstall: boolean } {
  try {
    const saved = JSON.parse(fs.readFileSync(prefsFile(), 'utf8')) as Record<string, unknown>;
    return { autoCheck: saved.autoCheck !== false, autoInstall: saved.autoInstall !== false };
  } catch {
    return { autoCheck: true, autoInstall: true };
  }
}

let state: UpdateState;
let busy: Promise<void> | null = null;

function set(patch: Partial<UpdateState>): void {
  state = { ...state, ...patch };
  for (const win of BrowserWindow.getAllWindows()) win.webContents.send('optimizaticus:updateState', state);
}

function notify(body: string): void {
  if (Notification.isSupported()) new Notification({ title: 'Optimizaticus', body }).show();
}

/** Runs one update task at a time; a second request waits for the first. */
function exclusive(task: () => Promise<void>): Promise<UpdateState> {
  busy ??= task()
    .catch((err: unknown) => set({ phase: 'error', message: err instanceof Error ? err.message : String(err) }))
    .finally(() => {
      busy = null;
    });
  return busy.then(() => state);
}

async function install(): Promise<void> {
  set({ phase: 'installing', message: 'Starting the update' });
  const revision = await applySource(root, (message) => set({ message }));
  set({ phase: 'ready', revision, message: 'Update installed. Restart to use it.' });
  notify('A new version is installed. Restart Optimizaticus to use it.');
}

async function check(): Promise<void> {
  if (state.phase === 'ready') return;
  set({ phase: 'checking', message: 'Checking for updates' });
  const lastCheckedAt = new Date().toISOString();
  if (isSource) {
    const found = await checkSource(root);
    const base = { lastCheckedAt, revision: found.revision, changes: found.changes };
    if (!found.updateAvailable) set({ ...base, phase: 'current', message: 'You are up to date.' });
    else if (found.blocked) set({ ...base, phase: 'blocked', message: found.blocked });
    else {
      set({ ...base, phase: 'available', message: 'An update is available.' });
      if (state.autoInstall) await install();
    }
    return;
  }
  const res = await checkGitHubReleaseUpdate(appVersion());
  if (res.error) set({ lastCheckedAt, phase: 'error', message: 'Could not check for updates. Try again later.' });
  else if (!res.updateAvailable) set({ lastCheckedAt, phase: 'current', message: 'You are up to date.', changes: [] });
  else {
    const notes = (res.releaseNotes ?? '').split('\n').map((l) => l.replace(/https?:\/\/\S+/g, '').trim()).filter(Boolean);
    set({ lastCheckedAt, phase: 'available', message: `Version ${res.latestVersion} is available.`, changes: notes.slice(0, 20), asset: res.recommendedAsset });
    notify(`Version ${res.latestVersion} is available.`);
  }
}

export const updates = {
  start(): void {
    state = { mode: isSource ? 'source' : 'packaged', phase: 'idle', version: appVersion(), revision: '', changes: [], message: '', ...loadPrefs() };
    const auto = () => {
      if (state.autoCheck) void exclusive(check);
    };
    setTimeout(auto, 5_000);
    setInterval(auto, CHECK_EVERY_MS).unref();
  },
  get: (): UpdateState => state,
  check: (): Promise<UpdateState> => exclusive(check),
  install: (): Promise<UpdateState> => exclusive(async () => {
    if (isSource && state.phase !== 'ready') await install();
  }),
  setPreferences(prefs: { autoCheck: boolean; autoInstall: boolean }): UpdateState {
    fs.mkdirSync(path.dirname(prefsFile()), { recursive: true });
    fs.writeFileSync(prefsFile(), JSON.stringify(prefs));
    set(prefs);
    return state;
  },
  restart(): void {
    if (busy) return;
    app.relaunch();
    app.quit();
  },
  /** Resolves once no update is running, so quitting never cuts a build in half. */
  idle: (): Promise<void> | null => busy,
};
