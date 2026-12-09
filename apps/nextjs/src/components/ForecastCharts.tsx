'use client';

import { useEffect, useState } from 'react';

export function ForecastCharts({ scanId }: { scanId: string }) {
  const [status, setStatus] = useState('starting');
  const [body, setBody] = useState('');

  useEffect(() => {
    setStatus('fetching');
    fetch(`/api/forecast/charts?scanId=${encodeURIComponent(scanId)}`)
      .then(async (r) => {
        const text = await r.text();
        setStatus(`status ${r.status}`);
        setBody(text.slice(0, 300));
      })
      .catch((e) => {
        setStatus('fetch error');
        setBody(String(e));
      });
  }, [scanId]);

  return (
    <div style={{ background: '#1e293b', color: '#f8fafc', padding: '12px', margin: '8px 0', fontFamily: 'monospace', fontSize: '12px', border: '2px solid #fbbf24' }}>
      <div>SCAN: {scanId}</div>
      <div>STATUS: {status}</div>
      <div>BODY: {body || '(empty)'}</div>
    </div>
  );
}
