'use client';

import { useState } from 'react';
import { MapPin, ArrowRight, Smartphone } from 'lucide-react';

// Recorded Stakeout positions, north up. A dot lies outside the 27-point area.
const scans = [
  { date: 'Dec 22', local: '.11.../111111/111122/4345X./67XXX./8TX...', ai: '.Yn.../nnYYnn/YnYYnY/nYnnn./nnnnn./nnn...' },
  { date: 'Dec 26', local: '.11.../111111/111111/11111./1112X./113...', ai: '.YY.../YYYYYY/YYYYYY/YYYYY./YYYYn./YYY...' },
];

function positions(s: string) {
  return Array.from(s.replaceAll('/', '')).map((v, index) => ({
    v, x: (index % 6) * 34 + 19, y: Math.floor(index / 6) * 34 + 19,
    hit: '123Y'.includes(v),
  })).filter(p => p.v !== '.');
}

export default function Scan() {
  const [ai, setAI] = useState(false);
  const label = ai ? 'Named in AI Overviews' : 'In the local top 3';
  return <figure className="sp-scan" aria-label="Ranger Guard mobile scan comparison">
    <div className="sp-scan-header">
      <div><h2>Ranger Guard</h2><p><MapPin size={14} aria-hidden /> Las Vegas, NV</p></div>
      <span className="sp-mono"><Smartphone size={15} aria-hidden />27 locations</span>
    </div>
    <p className="sp-keyword">“security patrol services near me”</p>
    <div className="sp-switch" role="group" aria-label="Compare search results">
      <button type="button" aria-pressed={!ai} onClick={() => setAI(false)}>Local Top 3</button>
      <button type="button" aria-pressed={ai} onClick={() => setAI(true)}>AI Overviews</button>
    </div>
    <div className="sp-comparison" aria-live="polite">
      {scans.map((scan,i) => {
        const dots = positions(ai ? scan.ai : scan.local);
        const hits = dots.filter(p => p.hit).length;
        return <div key={scan.date} className="sp-frame">
          <div className="sp-date sp-mono">{scan.date}, 2026</div>
          <div className="sp-metric"><b>{Math.round(hits * 100 / dots.length)}%</b> <span>{hits}/{dots.length}</span></div>
          <svg viewBox="0 0 208 208" role="img" aria-label={scan.date + ' · ' + label + ' at ' + hits + ' of ' + dots.length + ' locations'}>
            <defs>
              <pattern id={'sp-square'+i} width="34" height="34" x="2" y="2" patternUnits="userSpaceOnUse">
                <path d="M0 0H34V34H0Z" stroke="#29303a" fill="none" strokeWidth=".7"/>
                <path d="M15 0H19M17 0V2M0 15V19M0 17H2" stroke="#485363" />
              </pattern>
            </defs>
            <rect width="208" height="208" fill={'url(#sp-square'+i+')'} />
            {dots.map(({x,y,v,hit}) => <g key={x+'-'+y} transform={'translate('+x+' '+y+')'}>
              <circle r="13" stroke={hit ? '#68eec0' : '#66778c'} strokeWidth=".85" fill={hit ? (i ? '#56e8af' : '#4fd8a6') : '#252f3c'}/>
              <text textAnchor="middle" y="4.5" fontSize="13" fontWeight="700" fill={hit ? '#062c22' : '#c7d0dc'}>{v === 'T' ? 10 : v === 'Y' ? '✓' : v === 'n' || v === 'X' ? '–' : v}</text>
            </g>)}
          </svg>
        </div>;
      })}
      <span className="sp-direction"><ArrowRight size={19} aria-hidden /></span>
    </div>
    <div className="sp-legend"><span>{label}</span><span>{ai ? 'No mention' : 'Outside top 3'}</span></div>
    <figcaption>Same 27 locations. Search times and the displayed business name changed. These results don’t isolate the effect of any one edit.</figcaption>
  </figure>;
}
