// Per-document data. There is no bundled scan, customer, geographic or media fallback.
export const input=JSON.parse(document.getElementById('report-payload').textContent);
export const reviewed=input.reviewed || {};
export const historyScans=input.history || [];
export const hasAI=input.aiMode==='present'||input.aiMode==='sparse';
export const completeAI=hasAI&&input.scan.pins.every(p=>p.ai!=null&&p.localMeasured);
export const logo=input.logo;
