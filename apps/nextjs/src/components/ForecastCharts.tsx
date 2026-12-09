'use client';

import { useEffect, useState } from 'react';
import './forecast-charts.css';

export function ForecastCharts({ scanId }: { scanId: string }) {
  const [info, setInfo] = useState('loading…');

  useEffect(() => {
    fetch(`/api/forecast/charts?scanId=${scanId}`)
      .then(r => r.json())
      .then(data => {
        setInfo(`points: ${data.points?.length ?? 0} | raw: ${JSON.stringify(data).slice(0, 180)}`);
      })
      .catch(e => setInfo('error: ' + e.message));
  }, [scanId]);

  return (
    <div className="report-forecast-charts" style={{ border: '1px solid #fbbf24', padding: '8px' }}>
      <div style={{ fontSize: '12px', color: '#fbbf24' }}>DEBUG scanId={scanId}</div>
      <div style={{ fontSize: '12px', color: '#e2e8f0' }}>{info}</div>
    </div>
  );
}
