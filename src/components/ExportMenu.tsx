import { useState } from 'react';
import { exportCsv, exportPng } from '../export/exporters';
import { selectFilterState, useFilterStore } from '../state/useFilterStore';

export function ExportMenu() {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  return <div className="export-menu"><button type="button" className="export-trigger" aria-expanded={open} onClick={() => setOpen(!open)}>Export ▾</button>
    {open && <div className="export-options"><button type="button" onClick={() => { exportCsv(selectFilterState(useFilterStore.getState())); setOpen(false); }}>Filtered CSV</button><button type="button" onClick={async () => { setOpen(false); try { const root = document.getElementById('dashboard-export'); if (!root) throw new Error('Dashboard unavailable'); await exportPng(root); setError(''); } catch { setError('PNG export failed'); } }}>Dashboard PNG</button></div>}
    {error && <span role="alert">{error}</span>}
  </div>;
}
