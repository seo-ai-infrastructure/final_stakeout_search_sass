'use client';
import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { META_PIXEL_ID, META_CONSENT, metaChoice, metaGpc, metaSafePage, metaTrack, metaRevoke } from '@/lib/metaPixel';

export default function MetaPixel() {
  const path = usePathname();
  const [choice, setChoice] = useState<string | undefined>(undefined);
  const [visible, setVisible] = useState(false);
  const [settings, setSettings] = useState(false);
  useEffect(() => {
    const safe = /^\d{8,20}$/.test(META_PIXEL_ID) && metaSafePage() && !metaGpc();
    const billingPage = /^(www\.)?stakeoutsearch\.com$/.test(location.hostname) && ['/scans','/profiles','/office','/services','/prospects','/learn','/intelligence-lab'].includes(path) && !metaGpc();
    setVisible(Boolean(META_PIXEL_ID) && (safe || billingPage));
    setChoice(metaChoice());
    if (!safe) metaRevoke();
  }, [path]);
  useEffect(() => {
    if (choice !== 'yes' || !visible || !metaSafePage()) return;
    metaTrack('PageView');
    if (['/lab', '/serp-xray', '/pricing', '/pocket-test', '/stakeout-office', '/webinars', '/webinars/green-grids-dead-phones'].includes(path)) metaTrack('ViewContent', { content_name: path.slice(1) });
  }, [path, visible, choice]);
  function choose(value: 'yes' | 'no') {
    document.cookie = META_CONSENT + '=' + value + '; Path=/; Max-Age=15552000; SameSite=Lax; Secure';
    setChoice(value); setSettings(false);
    if (value === 'no') { metaRevoke(); for (const name of ['_fbp', '_fbc']) for (const domain of ['', '; Domain=.stakeoutsearch.com']) document.cookie = name + '=; Path=/; Max-Age=0; Secure' + domain; }
  }
  if (!visible) return null;
  if (choice && !settings) return <button type="button" onClick={() => setSettings(true)} className="fixed bottom-3 left-3 z-40 rounded-md border border-slate-700 bg-slate-950/95 px-3 py-1.5 text-xs text-slate-300 shadow-lg">Ad privacy choices</button>;
  return <aside aria-label="Optional ad measurement" className="fixed bottom-4 left-4 right-4 z-50 max-w-sm rounded-xl border border-slate-700 bg-slate-950 p-4 text-sm text-slate-200 shadow-2xl sm:right-auto">
    <p className="font-semibold text-white">Optional ad measurement</p>
    <p className="mt-1 text-xs leading-relaxed text-slate-300">Allow Meta to measure advertising visits, leads and purchases? You can decline and still use the site. <a className="underline" href="/privacy#cookies">Privacy policy</a></p>
    <div className="mt-3 flex gap-2"><button type="button" onClick={() => choose('no')} className="flex-1 rounded-md border border-slate-600 px-3 py-2">Decline</button><button type="button" onClick={() => choose('yes')} className="flex-1 rounded-md border border-slate-600 px-3 py-2 font-semibold">Allow</button></div>
  </aside>;
}
