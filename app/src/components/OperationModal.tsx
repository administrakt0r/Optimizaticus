import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Loader2, ShieldAlert, XCircle } from 'lucide-react';
import type { ExecutionProgressEvent } from '@core/types';

export interface OperationOptions {
  title: string;
  explanation: string;
  safetyNote?: string;
  taskIdPrefix?: string;
  initialStage?: ExecutionProgressEvent['stage'];
}

interface OperationState {
  open: boolean;
  running: boolean;
  succeeded: boolean;
  failed: boolean;
  title: string;
  explanation: string;
  safetyNote?: string;
  stage: ExecutionProgressEvent['stage'];
  statusMessage: string;
  progress: number;
  elapsedSec: number;
  logs: string[];
  errorMessage?: string;
  taskIdPrefix?: string;
}

const INITIAL_STATE: OperationState = {
  open: false,
  running: false,
  succeeded: false,
  failed: false,
  title: '',
  explanation: '',
  stage: 'running',
  statusMessage: '',
  progress: 0,
  elapsedSec: 0,
  logs: [],
};

interface OperationContextValue {
  runWithModal: <T>(opts: OperationOptions, fn: () => Promise<T>) => Promise<T>;
  isOperationRunning: boolean;
}

const OperationContext = createContext<OperationContextValue | null>(null);

export function useOperation(): OperationContextValue {
  const ctx = useContext(OperationContext);
  if (!ctx) {
    return {
      runWithModal: async <T,>(_opts: OperationOptions, fn: () => Promise<T>) => fn(),
      isOperationRunning: false,
    };
  }
  return ctx;
}

function formatElapsed(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const OperationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<OperationState>(INITIAL_STATE);
  const [showLogs, setShowLogs] = useState(true);
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const stateRef = useRef<OperationState>(state);
  const logEndRef = useRef<HTMLDivElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  stateRef.current = state;

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const closeModal = useCallback(() => {
    clearCloseTimer();
    const dlg = dialogRef.current;
    if (dlg?.open) dlg.close();
    setState(INITIAL_STATE);
  }, []);

  // Sync native <dialog> top-layer modal open/close state
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (state.open && !dlg.open) {
      dlg.showModal();
    } else if (!state.open && dlg.open) {
      dlg.close();
    }
  }, [state.open]);

  // Elapsed timer while running
  useEffect(() => {
    if (!state.open || !state.running) return;
    const id = window.setInterval(() => {
      setState((prev) => (prev.running ? { ...prev, elapsedSec: prev.elapsedSec + 1 } : prev));
    }, 1000);
    return () => window.clearInterval(id);
  }, [state.open, state.running]);

  // Subscribe to Electron main-process progress stream while open
  useEffect(() => {
    const off = window.optimizaticus.onProgress((evt) => {
      if (!stateRef.current.open) return;
      const prefix = stateRef.current.taskIdPrefix;
      if (prefix && !evt.taskId.startsWith(prefix)) return;

      setState((prev) => {
        if (!prev.open) return prev;
        const nextLogs = evt.line ? [...prev.logs.slice(-79), evt.line] : prev.logs;
        return {
          ...prev,
          stage: evt.stage,
          statusMessage: evt.message || prev.statusMessage,
          progress: typeof evt.progress === 'number' ? Math.max(0, Math.min(100, evt.progress)) : prev.progress,
          logs: nextLogs,
        };
      });
    });
    return off;
  }, []);

  // Auto-scroll console log
  useEffect(() => {
    if (showLogs) {
      logEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
  }, [state.logs.length, showLogs]);

  const runWithModal = useCallback(async <T,>(opts: OperationOptions, fn: () => Promise<T>): Promise<T> => {
    clearCloseTimer();
    setShowLogs(true);
    setState({
      open: true,
      running: true,
      succeeded: false,
      failed: false,
      title: opts.title,
      explanation: opts.explanation,
      safetyNote: opts.safetyNote,
      stage: opts.initialStage ?? 'running',
      statusMessage: 'Preparing operation…',
      progress: 8,
      elapsedSec: 0,
      logs: [],
      taskIdPrefix: opts.taskIdPrefix,
    });

    try {
      const result = await fn();
      setState((prev) => ({
        ...prev,
        running: false,
        succeeded: true,
        failed: false,
        stage: 'completed',
        progress: 100,
        statusMessage:
          prev.statusMessage && prev.statusMessage !== 'Preparing operation…'
            ? prev.statusMessage
            : 'Completed successfully.',
      }));
      closeTimerRef.current = window.setTimeout(() => {
        closeModal();
      }, 650);
      return result;
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setState((prev) => ({
        ...prev,
        running: false,
        succeeded: false,
        failed: true,
        stage: 'failed',
        errorMessage: msg,
        statusMessage: 'Operation encountered an error.',
        logs: [...prev.logs.slice(-79), `ERROR: ${msg}`],
      }));
      throw err;
    }
  }, [closeModal]);

  const stageLabel =
    state.stage === 'snapshot'
      ? 'Creating Snapshot'
      : state.stage === 'completed'
        ? 'Completed'
        : state.stage === 'failed'
          ? 'Failed'
          : 'Working';

  const stageClass =
    state.stage === 'completed'
      ? 'badge-safe'
      : state.stage === 'failed'
        ? 'badge-risky'
        : state.stage === 'snapshot'
          ? 'badge-caution'
          : 'badge-accent';

  return (
    <OperationContext.Provider value={{ runWithModal, isOperationRunning: state.running }}>
      {children}
      <dialog
        ref={dialogRef}
        className="op-dialog"
        aria-labelledby="op-dialog-title"
        aria-describedby="op-dialog-explanation"
        aria-busy={state.running}
        onCancel={(e) => {
          if (state.running) {
            e.preventDefault();
          } else {
            closeModal();
          }
        }}
      >
        <div className="op-dialog-inner">
          <div className="op-dialog-header">
            <div className="op-dialog-title-wrap">
              {state.running ? (
                <Loader2 size={22} className="op-spinner" aria-hidden="true" />
              ) : state.succeeded ? (
                <CheckCircle2 size={22} className="op-icon-safe" aria-hidden="true" />
              ) : (
                <XCircle size={22} className="op-icon-risky" aria-hidden="true" />
              )}
              <div>
                <h2 id="op-dialog-title" className="op-dialog-title">
                  {state.title}
                </h2>
                <div className="op-dialog-meta">
                  <span className={`badge ${stageClass}`}>{stageLabel}</span>
                  <span className="op-elapsed">Elapsed {formatElapsed(state.elapsedSec)}</span>
                </div>
              </div>
            </div>
          </div>

          <div id="op-dialog-explanation" className="op-explanation-box">
            <strong>What’s happening:</strong> {state.explanation}
          </div>

          {state.safetyNote && (
            <div className="op-safety-box">
              <ShieldAlert size={15} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{state.safetyNote}</span>
            </div>
          )}

          <div className="op-progress-wrap">
            <div className="op-progress-label">
              <span>{state.statusMessage}</span>
              <span>{Math.round(state.progress)}%</span>
            </div>
            <div className="op-progress-track" role="progressbar" aria-valuenow={Math.round(state.progress)} aria-valuemin={0} aria-valuemax={100}>
              <div
                className={`op-progress-fill ${state.running && state.progress <= 12 ? 'indeterminate' : ''} ${state.failed ? 'failed' : state.succeeded ? 'succeeded' : ''}`}
                style={{ width: `${state.running && state.progress <= 12 ? 35 : state.progress}%` }}
              />
            </div>
          </div>

          {state.failed && state.errorMessage && (
            <div className="alert-banner alert-caution" style={{ marginTop: 12 }}>
              <AlertTriangle size={16} style={{ flexShrink: 0 }} />
              <span>{state.errorMessage}</span>
            </div>
          )}

          {state.logs.length > 0 && (
            <div className="op-log-section">
              <button
                type="button"
                className="op-log-toggle"
                onClick={() => setShowLogs((v) => !v)}
              >
                <span>Live Operation Log ({state.logs.length})</span>
                {showLogs ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>
              {showLogs && (
                <div className="console-box op-console-box">
                  {state.logs.join('\n')}
                  <div ref={logEndRef} />
                </div>
              )}
            </div>
          )}

          {!state.running && (
            <div className="op-dialog-footer">
              <button type="button" className="btn btn-primary" onClick={closeModal}>
                Close
              </button>
            </div>
          )}
        </div>
      </dialog>
    </OperationContext.Provider>
  );
};
