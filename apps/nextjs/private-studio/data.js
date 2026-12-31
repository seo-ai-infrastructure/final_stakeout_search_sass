import {input,reviewed,hasAI,completeAI} from './input';
import {noPackText} from './mapLayers.mjs';
const s=input.scan;
const profile={zone:'America/New_York',...reviewed.profile};
const annotated=reviewed.createdAt===s.createdAt;
const map={...input.map};
if(annotated&&profile.basemap){
  Object.assign(map,profile.basemap);
  for(const key of ['image','light','aerial'])if(map[key])map[key]='?asset='+map[key].slice(1);
  profile.pdf=profile.pdf?'?asset='+profile.pdf.slice(1):null;
}
if(!map.image)map.image='data:image/svg+xml;base64,'+btoa('<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600"><defs><pattern id="g" patternUnits="userSpaceOnUse" width="30" height="30"><path d="M30 0H0V30" fill="none" stroke="#26394d"/></pattern></defs><rect width="100%" height="100%" fill="#101b27"/><rect width="100%" height="100%" fill="url(#g)"/></svg>');
for(const p of s.pins){
 p.media=reviewed.media?.[p.key]??null;
 p.frame=reviewed.frames?.[p.key]??null;
 // Only verified observations may populate customer-facing diagnostics.
 const journey=input.journey?.[p.key]??(annotated?reviewed.journey?.[p.key]:null);
 p.journey=p.video&&journey?journey:p.frame?{first:reviewed.chapters?.[p.key]?.[0]?.time,call:p.frame.openingCall,phone:p.frame.openingPhone,hours:p.frame.hours,listing:p.media?.time,listingCall:p.frame.call}:null;
 p.review=profile.review?.[p.key]??null;
 p.chapters=reviewed.chapters?.[p.key]??[];
 p.phone=profile.phone&&p.shown&&p.text?p.text.replace(/[^0-9]/g,'').includes(profile.phone):null;
 if(annotated&&profile.basemap){
  p.x=.5+(p.lng-s.centerLng)/(map.widthMiles*map.degreesPerMileX);
  p.y=.5+(s.centerLat-p.lat)/(map.heightMiles*map.degreesPerMileY);
 }
}
const all = s.pins.filter(p => p.status === 'COMPLETED'),
  total = all.length,
  business = s.targetBusiness,
  place = s.city + ', ' + s.stateCode,
  miles = +(s.spacingKm / 1.609344).toFixed(2);
const date = (t = s.createdAt) => !t?"Date unavailable":new Date(t).toLocaleDateString('en-US', {
  timeZone: profile.zone,
  month: 'short',
  day: 'numeric',
  year: 'numeric'
});
const time = t => !t?"Time unavailable":new Date(t).toLocaleTimeString('en-US', {
  timeZone: profile.zone,
  hour: 'numeric',
  minute: '2-digit',
  timeZoneName: 'short'
});
const pct = (n, t = total) => t ? Math.round(100 * n / t) + '%' : '—',
  count = (fn, list = all) => list.filter(fn).length,
  pinName = p => 'R' + (p.row + 1) + ' · C' + (p.col + 1),
  stamp = n => Math.floor(n / 60) + ':' + String(Math.floor(n % 60)).padStart(2, '0');
const panel = p => p.kind === 'other_onebox',
  top = p => p.kind==="own_onebox" || (!!p.local && p.local <= 3),
  ai = p => p.ai,
  both = p => top(p) && ai(p),
  either = p => top(p) || ai(p),
  gap = p => p.localMeasured && (!hasAI || p.ai!==null) && !either(p),
  extra = p => p.localMeasured && !top(p) && ai(p),
  blocked = p => p.local === 1 && p.above > 0;
const organic = p => s.targetDomain && p.organic.find(x => x.domain === s.targetDomain || x.domain?.endsWith('.' + s.targetDomain))?.rank;
const loc = p => p.kind==='own_onebox'?'Your 1-Box':panel(p)?'Rival 1-Box':p.kind==='none'?noPackText(p):p.kind==='outside'?'20+':p.local?'#'+p.local:'—';
const aival = p => p.shown==null?'Unmeasured':p.shown&&p.ai==null?'Unverified':!p.shown ? 'No overview' : p.featured ? '#' + p.featured : p.ai ? 'Included' : 'Absent';
const localColor = p => panel(p) ? 'sky' : ['none','unknown'].includes(p.kind)?'grey': !p.local ? 'red' : top(p) ? 'green' : p.local <= 5 ? 'gold' : p.local <= 10 ? 'orange' : 'red';
const co = (p, name) => p.competitors.indexOf(name) + 1;
const filters = [['All locations', () => true, 'local'], ['Local top 3', top, 'local'], ['AI visibility', ai, 'ai'], ['Combined reach', either, 'coverage'], ['Visibility gaps', gap, 'coverage'], ['AI beyond top 3', extra, 'coverage'], ['Both surfaces', both, 'coverage'], ['Top 3 only', p => top(p) && p.ai===false, 'coverage'], ['#1 with ads above', blocked, 'ads'], ['Single business', p=>panel(p)||p.kind==='own_onebox', 'local'], ['Phone number in AI', p => p.phone, 'ai'], ['No AI Overview', p => p.shown===false, 'ai'], ['AI without you', p => p.shown && !ai(p), 'ai'], ['Website in organic', p => organic(p), 'organic'], ['First AI card', p => p.featured === 1, 'ai'], ['Website cited in AI', p => p.site, 'ai'], ['Ads above listing', p => p.above > 0, 'ads'], ['Local Services Ads', p => p.ads.some(x => x.where === 'local_services'), 'ads'], ['AI Overview shown', p => p.shown, 'ai'], ['In AI text', p => p.named, 'ai'], ['Ranked AI card', p => p.featured, 'ai'], ['Local #1', p => p.local === 1, 'local'], ['Phone beyond top 3', p => p.phone && !top(p), 'ai'], ['Call button in frame', p => p.frame?.call, 'local'], ['Open in frame', p => p.frame?.hours === 'Open', 'local'], ['No ads above #1', p => p.local === 1 && p.above === 0, 'ads'], ['Rank review', p => p.review, 'local'], ['Any sponsored result', p => p.ads.length, 'ads'], ['Ads above top 3', p => top(p) && p.above > 0, 'ads'], ['Unmeasured ads', p => p.above == null, 'ads'], ['Opening screens', p => p.chapters.length, 'opening'], ['Number on first screen', p => p.frame?.openingPhone, 'opening'], ['Ads first', p => p.chapters[0]?.type === 'ads', 'opening'], ['AI first', p => p.chapters[0]?.type === 'ai', 'opening'], ['Map first', p => p.chapters[0]?.type === 'local', 'opening']].map(([label, fn, layer], id) => ({
  label,
  fn,
  layer,
  id
}));
const groups = [['local', 'Local rank'], ['ai', 'AI Overview'], ['coverage', 'Coverage'], ['ads', 'Ads above'], ['organic', 'Organic']];
const legends = {
  local: [['green', '1–3'], ['gold', '4–5'], ['orange', '6–10'], ['red', all.some(p => p.local > 10) ? '11–20+' : '20+'], ['sky', '1-Box (single business)'], ['star', 'In AI answer']],
  ai: [['purple', 'Card position'], ['cyan', 'No card rank'], ['red', 'Absent'], ['grey', 'No overview']],
  opening: [['gold', 'Ads first'], ['purple', 'AI first'], ['green', 'Map first'], ['cyan', 'Phone number visible']],
  coverage: [['green', 'Both'], ['cyan', 'Top 3 only'], ['purple', 'AI only'], ['red', 'Neither']],
  ads: [['green', 'None'], ['gold', '1–2'], ['orange', '3–4'], ['red', '5+'], ['grey', 'Unmeasured']],
  organic: [['green', '1–3'], ['gold', '4–5'], ['orange', '6–10'], ['red', '11+'], ['grey', 'Not captured']]
};
function symbol(p, layer) {
  if(layer==='ai'&&p.ai==null)return ['—','grey'];
  if(layer==='coverage'&&(!p.localMeasured||p.ai==null))return ['—','grey'];
  if (layer === 'ai') return p.featured ? [p.featured, 'purple'] : p.ai ? ['✓', 'cyan'] : !p.shown ? ['—', 'grey'] : ['×', 'red'];
  if (layer === 'ads') return [p.above ?? '—', p.above == null ? 'grey' : !p.above ? 'green' : p.above < 3 ? 'gold' : p.above < 5 ? 'orange' : 'red'];
  if (layer === 'organic') return organic(p) ? [organic(p), localColor({
    local: organic(p)
  })] : ['—', 'grey'];
  if (layer === 'opening') return {
    ads: ['Ads', 'gold'],
    ai: ['AI', 'purple'],
    local: ['Map', 'green']
  }[p.chapters[0]?.type] || ['—', 'grey'];
  if (layer === 'coverage') return both(p) ? ['Both', 'green'] : top(p) ? ['Top 3', 'cyan'] : ai(p) ? ['AI', 'purple'] : ['×', 'red'];
  return [p.local || loc(p), localColor(p)];
}
function relative(p) {
  const dx = (p.lng - s.centerLng) / map.degreesPerMileX,
    dy = (p.lat - s.centerLat) / map.degreesPerMileY,
    d = Math.hypot(dx, dy);
  return d < .05 ? 'Grid center' : +d.toFixed(1) + ' mi ' + ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][(8 + Math.round(Math.atan2(dx, dy) / Math.PI * 4)) % 8] + ' of center';
}
const rivals = [...new Set(all.flatMap(p => [...p.competitors, ...p.names]))].map(name => {
  const f = [p => !panel(p) && co(p, name) > 0 && co(p, name) <= 3, p => !panel(p) && co(p, name) === 1, p => p.names.includes(name), p => panel(p) && co(p, name) === 1];
  return {
    name,
    f,
    n: f.map(fn => count(fn))
  };
});
const places = [...rivals].filter(x => x.name !== business).sort((a, b) => b.n[0] - a.n[0] || b.n[2] - a.n[2]);
function theirLocal(p, name) {
  if (name === business) return panel(p) ? '—' : loc(p);
  return panel(p) ? co(p, name) ? '1-Box' : '—' : co(p, name) ? '#' + co(p, name) : '—';
}
function theirAI(p, name) {
  return !p.shown ? 'No overview' : name === business ? aival(p) : p.names.includes(name) ? 'Included' : 'Absent';
}
export { s, profile, map, all, total, business, place, miles, date, time, pct, count, pinName, stamp, panel, top, ai, both, either, gap, extra, blocked, organic, loc, aival, localColor, co, filters, groups, legends, symbol, relative, rivals, places, theirLocal, theirAI };
