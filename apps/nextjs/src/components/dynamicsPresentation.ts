import type {Dynamics,Point} from '@stakeout/core/searchDynamics';

const coordinate=(p:{rowIdx:number;colIdx:number})=>p.rowIdx+':'+p.colIdx;
const rowOrder=(a:{rowIdx:number;colIdx:number},b:{rowIdx:number;colIdx:number})=>a.rowIdx-b.rowIdx||a.colIdx-b.colIdx;
// Existing snapshots may be inconsistent. Keep the first receipt for a coordinate rather
// than inventing a rank from competing entries; order the visible points geographically.
export function uniqueEvidencePoints(points:Point[]):Point[]{
 const unique=new Map<string,Point>();
 for(const p of points){const k=coordinate(p);if(!unique.has(k))unique.set(k,p);}
 return [...unique.values()].sort(rowOrder);
}
type Challenger=Dynamics['pressure']['points'][number];
const compare=(a:Challenger,b:Challenger)=>b.pressureScore-a.pressureScore||a.rank-b.rank||rowOrder(a,b)||a.id.localeCompare(b.id);
// The stored list is limited to the highest-scoring points. Counts refer to these returned
// radar points, not all locations where a rival was captured.
export function groupChallengers(points:Challenger[]){
 const groups=new Map<string,Challenger[]>();
 for(const p of [...points].sort(compare)){
  const name=p.name.trim().toLowerCase().replace(/\s+/g,' ');
  const group=groups.get(name)??[];
  if(!group.some(q=>coordinate(q)===coordinate(p)))group.push(p);
  groups.set(name,group);
 }
 return [...groups.values()].map(points=>({leader:points[0],points,pointCount:points.length}))
  .sort((a,b)=>b.leader.pressureScore-a.leader.pressureScore||a.leader.rank-b.leader.rank||b.pointCount-a.pointCount||a.leader.name.localeCompare(b.leader.name)||rowOrder(a.leader,b.leader));
}
