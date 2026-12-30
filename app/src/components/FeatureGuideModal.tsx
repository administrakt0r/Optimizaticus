import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { BookOpen, ExternalLink, HelpCircle, ShieldCheck } from 'lucide-react';
import { getFeatureDoc } from '@core/docs/featureDocs';
import type { FeatureDocEntry } from '@core/types';
import { RiskBadge } from './SharedComponents';

interface DocsContextValue {
  openDoc: (docId: string) => void;
}

const DocsContext = createContext<DocsContextValue | null>(null);

export function useDocs(): DocsContextValue {
  const ctx = useContext(DocsContext);
  if (!ctx) {
    return { openDoc: () => undefined };
  }
  return ctx;
}

export const DocHelpButton: React.FC<{
  docId: string;
  label?: string;
  compact?: boolean;
}> = ({ docId, label = 'How this works', compact = false }) => {
  const { openDoc } = useDocs();
  return (
    <button
      type="button"
      className={compact ? 'btn-doc-chip compact' : 'btn-doc-chip'}
      onClick={() => openDoc(docId)}
      title={`Open documentation for ${label}`}
    >
      <HelpCircle size={13} />
      {!compact && <span>{label}</span>}
    </button>
  );
};

export const DocsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [activeDoc, setActiveDoc] = useState<FeatureDocEntry | null>(null);
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  const openDoc = useCallback((docId: string) => {
    const found = getFeatureDoc(docId);
    if (found) setActiveDoc(found);
  }, []);

  const closeDoc = useCallback(() => {
    const dlg = dialogRef.current;
    if (dlg?.open) dlg.close();
    setActiveDoc(null);
  }, []);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (activeDoc && !dlg.open) {
      dlg.showModal();
    } else if (!activeDoc && dlg.open) {
      dlg.close();
    }
  }, [activeDoc]);

  const handleOpenGitHub = async () => {
    if (!activeDoc) return;
    await window.optimizaticus.openDocUrl(activeDoc.githubUrl);
  };

  return (
    <DocsContext.Provider value={{ openDoc }}>
      {children}
      <dialog
        ref={dialogRef}
        className="doc-dialog"
        aria-labelledby="doc-dialog-title"
        onCancel={(e) => {
          e.preventDefault();
          closeDoc();
        }}
        onClick={(e) => {
          if (e.target === dialogRef.current) closeDoc();
        }}
      >
        {activeDoc && (
          <div className="doc-dialog-inner">
            <div className="doc-dialog-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <BookOpen size={20} style={{ color: 'var(--accent)' }} />
                <div>
                  <div className="doc-section-pill">{activeDoc.section}</div>
                  <h2 id="doc-dialog-title" className="op-dialog-title">
                    {activeDoc.title}
                  </h2>
                </div>
              </div>
              {activeDoc.riskLevel === 'info' ? (
                <span className="badge badge-accent">Read-only / Info</span>
              ) : (
                <RiskBadge risk={activeDoc.riskLevel} />
              )}
            </div>

            <p className="doc-summary">{activeDoc.shortSummary}</p>

            <div className="doc-block">
              <h3>What it does</h3>
              <p>{activeDoc.whatItDoes}</p>
            </div>

            <div className="doc-grid-2">
              <div className="doc-block">
                <h3>Linux behavior</h3>
                <p>{activeDoc.howItWorksLinux}</p>
              </div>
              <div className="doc-block">
                <h3>Windows behavior</h3>
                <p>{activeDoc.howItWorksWindows}</p>
              </div>
            </div>

            <div className="op-safety-box" style={{ marginTop: 12 }}>
              <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 1, color: 'var(--safe)' }} />
              <span>
                <strong>Safety notes:</strong> {activeDoc.safetyNotes}
              </span>
            </div>

            <div className="doc-dialog-footer">
              <button type="button" className="btn btn-secondary" onClick={handleOpenGitHub}>
                <ExternalLink size={14} /> Open Full Docs on GitHub
              </button>
              <button type="button" className="btn btn-primary" onClick={closeDoc}>
                Close
              </button>
            </div>
          </div>
        )}
      </dialog>
    </DocsContext.Provider>
  );
};
