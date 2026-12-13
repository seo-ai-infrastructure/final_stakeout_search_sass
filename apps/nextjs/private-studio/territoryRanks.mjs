import {normalize} from './signals.mjs';
import {rankMark} from './mapLayers.mjs';

// Rank only local results. AI name order and advertiser order have no rank meaning.
export function localResult(pin, business) {
  const brand = normalize(business);
  const positions = new Map(), names = new Map();
  const unknown = {left:'?', positions:new Map(), review:true};
  if (pin.review || !pin.kind || pin.kind === 'unknown') return unknown;
  const left = rankMark(pin).label;
  if (pin.kind === 'own_onebox' || pin.kind === 'other_onebox') {
    return {left:pin.kind==='own_onebox'?left:'—', positions, panel:pin.kind === 'own_onebox' ? brand : normalize(pin.holder || pin.competitors?.[0])};
  }
  if (pin.kind === 'none') return {left, positions};
  if (left === '—' || (pin.kind==='ranked' && (!Number.isInteger(pin.local) || pin.local<1))) return unknown;
  const list = pin.competitors || [];
  const ranks = pin.packPositions;
  // The legacy name-only fallback is safe to index only for a complete top three.
  if (ranks || list.length === 3) {
    for (const [i,name] of list.entries()) {
      const key = normalize(name), rank = ranks ? ranks[i] : i+1;
      if (!key || !Number.isInteger(rank) || rank<1 || rank>3 || names.has(rank) || positions.has(key)) return unknown;
      if (key === brand && rank !== pin.local) return unknown;
      positions.set(key,rank);
      names.set(rank,name);
    }
  }
  const mine = pin.kind === 'ranked' && pin.local <= 3;
  if (mine && names.has(pin.local) && normalize(names.get(pin.local)) !== brand) {
    // A listing may have been renamed. Don't show two businesses at the same rank.
    return {left,positions:new Map(),mine,review:true,leader:pin.local===1?business:undefined};
  }
  return {left,positions,mine,review:positions.size!==3,leader:mine && pin.local===1?business:names.get(1)};
}

export function localPair(result, rival) {
  const {left,positions,panel,review} = result;
  const key = normalize(rival);
  const right = panel && panel === key ? '1-Box' : positions.get(key)?.toString() || (review?'?':'—');
  return {left,right,winner:left==='1'?'mine':right==='1'?'theirs':''};
}

export function standings(pins, business) {
  const results = new Map(), winners = new Map();
  for (const pin of pins) {
    const result = localResult(pin,business);
    results.set(pin,result);
    if (!result.leader) continue;
    const key = normalize(result.leader);
    if (!winners.has(key)) winners.set(key,{key,name:result.leader,mine:key===normalize(business),pins:[]});
    winners.get(key).pins.push(pin);
  }
  const board = Array.from(winners.values()).sort((a,b)=>b.pins.length-a.pins.length || a.name.localeCompare(b.name));
  return {results,board,known:board.reduce((sum,row)=>sum+row.pins.length,0)};
}
