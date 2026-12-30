import React, { useMemo, useState } from 'react';
import { BookOpen, ExternalLink, Search, ShieldCheck } from 'lucide-react';
import { FEATURE_DOCS, GITHUB_DOCS_BASE_URL, GITHUB_REPO_URL } from '@core/docs/featureDocs';
import { RiskBadge } from '../components/SharedComponents';

export const DocsView: React.FC = () => {
  const [search, setSearch] = useState('');
  const [section, setSection] = useState<string>('all');

  const sections = useMemo(() => {
    return ['all', ...Array.from(new Set(FEATURE_DOCS.map((d) => d.section)))];
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return FEATURE_DOCS.filter((doc) => {
      if (section !== 'all' && doc.section !== section) return false;
      if (!q) return true;
      return (
        doc.title.toLowerCase().includes(q) ||
        doc.shortSummary.toLowerCase().includes(q) ||
        doc.whatItDoes.toLowerCase().includes(q) ||
        doc.howItWorksLinux.toLowerCase().includes(q) ||
        doc.howItWorksWindows.toLowerCase().includes(q) ||
        doc.safetyNotes.toLowerCase().includes(q)
      );
    });
  }, [search, section]);

  const openUrl = (url: string) => {
    void window.optimizaticus.openDocUrl(url);
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Feature Docs & Guides</h1>
          <p className="page-subtitle">
            Complete offline manual synced with the public GitHub documentation. Every tool explains exactly what it touches and why it is safe.
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-secondary" onClick={() => openUrl(GITHUB_DOCS_BASE_URL)}>
            <ExternalLink size={14} /> View docs/FEATURES.md
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => openUrl(`${GITHUB_REPO_URL}/releases`)}>
            <ExternalLink size={14} /> GitHub Releases
          </button>
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="toolbar">
          <div className="search-input-wrap" style={{ flex: 1, minWidth: 220 }}>
            <Search size={14} />
            <input
              className="input"
              placeholder="Search Docker, BuildKit, Cargo, largest files, SHA-256, snapshots..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="pill-row">
            {sections.map((s) => (
              <button
                key={s}
                type="button"
                className={`pill-btn ${section === s ? 'active' : ''}`}
                onClick={() => setSection(s)}
              >
                {s === 'all' ? 'All Sections' : s}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gap: 14 }}>
        {filtered.map((doc) => (
          <div key={doc.id} className="card">
            <div className="card-header" style={{ alignItems: 'flex-start', gap: 12 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                  <BookOpen size={15} style={{ color: 'var(--accent)' }} />
                  <span className="doc-section-pill">{doc.section}</span>
                  {doc.riskLevel === 'info' ? (
                    <span className="badge badge-accent">Info</span>
                  ) : (
                    <RiskBadge risk={doc.riskLevel} />
                  )}
                </div>
                <h3 className="card-title">{doc.title}</h3>
                <p style={{ margin: '4px 0 0', fontSize: 13, color: 'var(--text-secondary)' }}>{doc.shortSummary}</p>
              </div>
              <button type="button" className="btn btn-secondary" onClick={() => openUrl(doc.githubUrl)}>
                <ExternalLink size={13} /> Open on GitHub
              </button>
            </div>

            <div className="doc-block" style={{ marginTop: 10 }}>
              <strong>What it does:</strong> {doc.whatItDoes}
            </div>

            <div className="doc-grid-2" style={{ marginTop: 8 }}>
              <div className="doc-block">
                <h3>Linux</h3>
                <p>{doc.howItWorksLinux}</p>
              </div>
              <div className="doc-block">
                <h3>Windows</h3>
                <p>{doc.howItWorksWindows}</p>
              </div>
            </div>

            <div className="op-safety-box" style={{ marginTop: 10 }}>
              <ShieldCheck size={14} style={{ flexShrink: 0, color: 'var(--safe)' }} />
              <span>
                <strong>Safety:</strong> {doc.safetyNotes}
              </span>
            </div>
          </div>
        ))}

        {filtered.length === 0 && (
          <div className="card" style={{ textAlign: 'center', color: 'var(--text-muted)', padding: 32 }}>
            No documentation entries match “{search}”.
          </div>
        )}
      </div>
    </div>
  );
};
