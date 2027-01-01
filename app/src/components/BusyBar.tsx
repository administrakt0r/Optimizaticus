import React, { useEffect, useState } from 'react';

/** Thin bar along the top whenever the app is doing work. */
export const BusyBar: React.FC = () => {
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState(false);
  useEffect(() => window.optimizaticus.onBusy(setBusy), []);
  // Short tasks finish before the delay, so the bar does not flicker.
  useEffect(() => {
    if (!busy) return setVisible(false);
    const timer = window.setTimeout(() => setVisible(true), 250);
    return () => window.clearTimeout(timer);
  }, [busy]);
  return visible ? <div className="busy-bar" role="progressbar" aria-label="Working" /> : null;
};

export const Loading: React.FC<{ label: string }> = ({ label }) => (
  <div className="card loading-card" role="status">
    <div className="loading-spinner" aria-hidden="true" />
    <span>{label}</span>
    <div className="skeleton" />
    <div className="skeleton" />
    <div className="skeleton" />
  </div>
);
