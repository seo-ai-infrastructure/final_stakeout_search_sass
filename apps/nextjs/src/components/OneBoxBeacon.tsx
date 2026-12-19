import React from 'react';

// Shared by Reporting 2.0 and the main report. No map data or report initialization here.
export function Crown({size=22}){
 return <svg width={size} height={size} viewBox="0 0 26 24" aria-hidden="true" fill="currentColor">
   <path d="m2.5 6.7 5.9 4 4.6-7.3 4.6 7.3 5.9-4-2.8 10.9H5.3Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round"/>
   <rect x="5.2" y="19.4" width="15.6" height="2.1" rx="1"/>
   <circle cx="2.5" cy="6.5" r="1.8"/><circle cx="13" cy="3.3" r="1.8"/><circle cx="23.5" cy="6.5" r="1.8"/>
 </svg>
}
export function OneBoxBeacon({ own }: { own: boolean }){
 return <span aria-hidden="true" className={'ov-beacon '+(own?'ov-you':'ov-them')}>
   <svg className="ov-shield" viewBox="0 0 56 59">
    <path d="M28 2C41.4 2 51 11.5 51 24v11.2c0 4.9-1.8 8.4-6.9 11L28 56 11.9 46.2C6.8 43.6 5 40.1 5 35.2V24C5 11.5 14.6 2 28 2Z" fill="var(--plate)" stroke="var(--rim)" strokeWidth="2.1"/>
    <path d="M10 21C13 1 43 1 46 21" stroke="#ffffff38" fill="none" strokeWidth="1.4"/>
   </svg>
   <Crown/><b>{own?'YOU':'RIVAL'}</b>
 </span>
}

export function OneBoxBadge({ own }: { own: boolean }) {
  return <span className="report-onebox-badge"><OneBoxBeacon own={own} /></span>;
}

export function OneBoxKey({ own, count }: { own: boolean; count?: number }) {
  return (
    <span className="report-onebox-key">
      <OneBoxBadge own={own} />
      {own ? 'Your OneBox' : 'Competitor OneBox'}{count != null && ` (${count})`}
    </span>
  );
}
