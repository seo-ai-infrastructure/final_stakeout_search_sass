import { InputError } from '@stakeout/core/grid';
import { blueprintModules, blueprintRules, blueprintWeights } from '@stakeout/core/officeBlueprintProtocol';
import { OFFICE_MODEL_LIMITS, type OfficeModelSelection } from '@stakeout/core/officeModelTypes';
import { officeModelCostMicros, requestOfficeInterpretation } from '@stakeout/core/officeModel';
import { loadOfficeModelKey, resolveOfficeModelSelection } from '@stakeout/core/officeModelStore';
import { reserveBlueprint, settleBlueprint, type BlueprintRow } from '@stakeout/core/officeBlueprintStore';
import type { BlueprintInput } from './officeBlueprint';

type Dict = Record<string,unknown>;
const object = (v:unknown):v is Dict => !!v && typeof v==='object' && !Array.isArray(v);
const nonempty = (v:unknown):v is string => typeof v==='string' && Boolean(v.trim());
const compact = (v:unknown,max=700) => {
  const s=JSON.stringify(v);
  return s.length<=max ? v : s.slice(0,max)+'… [excerpt]';
};
const dependencies:Record<number,number[]> = {
  5:[4,3],7:[6,4],8:[4,3],9:[8,4],10:[9,8,5],11:[9,10],12:[11,9,5],13:[11,12,10],
  14:[5,8],15:[14,8],16:[10,14],17:[16,11],18:[11,12],19:[13,10],20:[9,8,13],
  21:[20,9,8],22:[9,12],23:[11,17,18],24:[9,11],25:[23,16,15,10,8],26:[25,24,7],
  27:[8,25,9],28:[27,25,23,20,14,10],29:[28,27,13,10,14,23],30:[29,28],31:[30,26,24],
  32:[28,25,29,30,7],33:[32,29,30,25],34:[32,28,29,30,27,25,14,10],
};

function providerBody(sel:OfficeModelSelection,instructions:string,context:Dict,max:number) {
  const content = JSON.stringify(context);
  if (sel.provider==='google') return {
    systemInstruction:{parts:[{text:instructions}]},contents:[{role:'user',parts:[{text:content}]}],
    generationConfig:{maxOutputTokens:max,thinkingConfig:{thinkingLevel:'LOW'},responseMimeType:'application/json'},
  };
  if(sel.provider==='openai')return {
    model:sel.model,store:false,reasoning:{effort:'none'},max_output_tokens:max,instructions,
    input:[{role:'user',content:[{type:'input_text',text:'Return JSON for this evidence. '+content}]}],text:{format:{type:'json_object'}},
  };
  return {model:sel.model,max_tokens:max,system:instructions,messages:[{role:'user',content}]};
}

// Send a bounded, section-specific projection. The immutable snapshot stays available in full in Office.
export function blueprintRequest(sel:OfficeModelSelection,input:BlueprintInput,results:BlueprintRow['results'],section:number) {
  const mod=blueprintModules.find(m=>m.id===section);
  if(!mod)throw new InputError('Choose a section from the outline.');
  const {scope,selection,evidence:e,pages,inspect,...facts}=input;
  // Blueprint sections have their own per-call reservation. Google also enforces its catalog output cap.
  const max=sel.provider==='google'?sel.maxOutputTokens:4096;
  const instructions=[blueprintRules,mod.id+'. '+mod.title,mod.instructions,
    'Use the supplied snapshot only. No live tools. URL leads without a read page remain unverified. Include no credentials, private contacts or hidden addresses. Table and page excerpts are bounded samples.',
    'Return ONE valid compact JSON object with exactly these top-level keys: '+mod.keys.join(', ')+'. No Markdown fences. Complete the JSON within 3100 tokens. Each value must be a nonempty object or array. Use concise fields. If evidence is insufficient, give a verification task instead of an empty result.'].join('\n');
  const context:Dict={facts,period:e.period,capturedAt:e.capturedAt,
    source_status:e.sources.map(s=>[s.id,s.status,s.scope?.slice(0,120)]),
    reporting_page:selection.pageUrl??null,partial_context:true,prior_sections:Object.keys(results).map(Number)};
  const parts: [string,unknown][]=[];
  if(section>=32)parts.push(['deliverables',blueprintModules.map(m=>[m.id,m.keys,results[m.id]?'draft':'pending'])]);
  const metrics=e.metrics.map(m=>[m.id,m.value,m.previous,m.unit]);
  const summary={columns:['metric','current','previous','unit'],values:metrics};
  // Keep the sample definition with each observed ranking percentage.
  const denominators=Object.fromEntries(e.metrics.filter(m=>m.id.startsWith('scan.')).map(m=>[m.id,m.note.slice(0,200)]));
  if(Object.keys(denominators).length)parts.push(['scan_denominators',denominators]);
  const profile=Object.entries(e.listing??{}).map(([key,v])=>['profile.'+key,compact(v,section===10?1250:400)] as [string,unknown]);
  const scan=e.scan?compact(e.scan,1100):null;
  const web=pages.map((p,index)=>['page.'+(index+1),{url:p.url,status:p.status,title:p.title,relationship:p.relationship,
    robots:p.robots,headings:p.headings?.slice(0,5),schema:p.schemaTypes,canonical:p.canonical,description:p.description,
    targetLinks:p.targetLinks?.slice(0,4),excerpt:p.excerpt?.slice(0,section===13?900:320),
    ...(section===18?{links:p.links?.slice(0,6)}:{})}] as [string,unknown]);
  const tables=e.tables.map(t=>['table.'+t.id,t.rows.slice(0,5)] as [string,unknown]);
  const priority = section===21 ? ['conversation-turns','conversation-competitors','conversation-themes']
    : [8,20,27].includes(section) ? ['scan-competitors','ai-citation-domains','conversation-competitors','scan-comparisons']
    : section===24 ? ['gsc-query-pages','ga4-pages','ga4-events','ga4-channels','gsc-queries']
    : [14,15].includes(section) ? ['ai-citation-domains','scan-competitors']
    : ['gsc-query-pages','gsc-queries','gsc-pages','ga4-pages'];
  const order=(id:string)=>{const i=priority.indexOf(id.slice(6));return i<0?99:i;};
  tables.sort(([a],[b])=>order(a)-order(b));
  if(section===30) {
    const slots=[];
    for(let start=1;start<=90;) {
      const week=Math.ceil(start/7),ends=[14,30,60,90],phase=ends.findIndex(n=>n>=start)+1;
      const end=Math.min(week*7,ends[phase-1]);
      slots.push([week,start,end,phase]);
      start=end+1;
    }
    parts.push(['required_calendar',{columns:['week','day_start','day_end','phase'],rows:slots}]);
  }
  if(section===30&&Array.isArray(results[29]?.implementation_work_orders)) {
    parts.push(['tasks',results[29].implementation_work_orders.filter(object).map(t=>({id:t.task_id,owner:t.assigned_role,change:compact(t.required_change??'',180),requires:t.dependencies}))]);
  }
  const ids=dependencies[section]??[2,1];
  const earlier=ids.filter(id=>results[id]).map((id,i)=>['draft.'+id,compact(results[id],i===0?1850:630)] as [string,unknown]);
  if(section>=28)parts.push(...earlier);
  if([8,20,21,24,25,26,27,31].includes(section))parts.push(['scan',scan],['measurements',summary],...tables.slice(0,3));
  if([2,10,13,16,17,25].includes(section))parts.push(...profile);
  if([9,11,12,13,14,15,22,28].includes(section))parts.push(...tables.slice(0,2));
  if([3,5,11,12,13,14,15,16,17,18,19,20,22,23].includes(section))parts.push(...web);
  parts.push(['measurements',summary],['limits',compact(e.limitations,1150)],['scan',scan],...earlier,...profile,...tables,...web);
  if(section>=32) for(const [k,v] of Object.entries(results))parts.push(['draft.'+k,compact(v,240)]);
  let body=providerBody(sel,instructions,context,max);
  const bytes=(b:object)=>Buffer.byteLength(JSON.stringify(b));
  const reserve=(b:object)=>officeModelCostMicros(sel.provider,2*bytes(b)+4096,max,sel.model);
  const fits=(b:object)=>bytes(b)<=OFFICE_MODEL_LIMITS.maxInputBytes&&reserve(b)<=sel.maxCostMicros;
  if(!fits(body))throw new InputError('The business details exceed this model’s input limit. Shorten the extra context and start a new blueprint.',413);
  for(const [key,value] of parts) {
    if(key in context || value==null)continue;
    context[key]=value;
    const next=providerBody(sel,instructions,context,max);
    if(fits(next))body=next;else delete context[key];
  }
  return {body,reservedMicros:reserve(body)};
}

function safeJson(x:unknown,depth=0):boolean {
  if(depth>18)return false;
  if(typeof x==='string')return !/[\u0000\uD800-\uDFFF]|(?:sk-|AIza)[\w-]{24,}/u.test(x);
  if(x && typeof x==='object')return Object.entries(x).every(([k,v])=>!['__proto__','prototype','constructor'].includes(k)&&safeJson(k,depth+1)&&safeJson(v,depth+1));
  return typeof x!=='number'||Number.isFinite(x);
}

export function blueprintResult(section:number,raw:unknown,previous:BlueprintRow['results']={}):Dict|null {
  const mod=blueprintModules.find(m=>m.id===section);
  if(!mod||!object(raw)||!safeJson(raw)||Object.keys(raw).length!==mod.keys.length||
     !mod.keys.every(k=>Object.hasOwn(raw,k)&&(object(raw[k])||Array.isArray(raw[k]))&&Object.keys(raw[k]).length>0))return null;
  if(section===25) {
    const r=raw.readiness_index;
    if(!object(r)||!Array.isArray(r.components))return null;
    let known=0,earned=0;
    const components=Object.entries(blueprintWeights).map(([key,weight])=>{
      const c=(r.components as unknown[]).find(v=>object(v)&&v.key===key);
      if(!object(c))return {key,weight,score:null,attainable:null,evidence:[],gaps:['No supporting assessment supplied.']};
      const valid=(n:unknown)=>typeof n==='number'&&n>=0&&n<=weight;
      const score=valid(c.score)&&Array.isArray(c.evidence)&&c.evidence.some(nonempty)?Number(c.score):null;
      if(score!==null){known+=weight;earned+=score;}
      return {...c,key,weight,score,attainable:valid(c.attainable)?c.attainable:null};
    });
    return {readiness_index:{components,known_weight:known,earned_points:known?Number(earned.toFixed(2)):null,
      score:known?Math.round(100*earned/known):null,evidence_coverage_pct:known}};
  }
  if(section===29) {
    const tasks=raw.implementation_work_orders;
    if(!Array.isArray(tasks)||!tasks.length||!tasks.every(t=>object(t)&&nonempty(t.task_id)&&nonempty(t.assigned_role)&&
      nonempty(t.required_change)&&Array.isArray(t.acceptance_criteria)&&t.acceptance_criteria.some(nonempty)))return null;
    const names=new Set(tasks.map(t=>t.task_id));
    if(names.size!==tasks.length)return null;
    const edges=new Map(tasks.map(t=>[t.task_id,t.dependencies??[]]));
    const visited=new Set<string>(),active=new Set<string>();
    function validTask(id:string):boolean {
      if(visited.has(id))return true;
      if(active.has(id))return false;
      const needs=edges.get(id);
      if(!Array.isArray(needs))return false;
      active.add(id);
      if(!needs.every(dep=>nonempty(dep)&&validTask(dep)))return false;
      active.delete(id);
      visited.add(id);
      return true;
    }
    if(!tasks.every(t=>validTask(t.task_id)))return null;
  }
  if(section===30) {
    const plan=raw.ninety_day_roadmap;
    const tasks=previous[29]?.implementation_work_orders;
    const ids=new Set(Array.isArray(tasks)?tasks.filter(object).map(t=>t.task_id):[]);
    if(!Array.isArray(plan))return null;
    let next=1;
    for(const row of plan) {
      const ends=[14,30,60,90],phase=ends.findIndex(end=>next<=end)+1;
      if(!phase||!object(row)||row.phase!==phase||row.day_start!==next||typeof row.day_end!=='number'||!Number.isInteger(row.day_end)||row.day_end<next||row.day_end>ends[phase-1]||
        row.week!==Math.ceil(next/7)||Math.ceil(row.day_end/7)!==row.week||!Array.isArray(row.task_ids)||row.task_ids.some(id=>!ids.has(id)))return null;
      next=row.day_end+1;
    }
    if(next!==91)return null;
  }
  if(section===34&&(!object(raw.executive_summary)||!nonempty(raw.executive_summary.first_action)))return null;
  return raw;
}

export async function runBlueprintSection(run:BlueprintRow,actorId:string,section:number,expected:Dict) {
  const {userId,id}=run;
  const sel=await resolveOfficeModelSelection(userId);
  if(expected.model!==sel.model||expected.provider!==sel.provider||expected.fundingMode!==sel.fundingMode)
    throw new InputError('Model settings changed. Refresh Office to review the new connection.',409);
  const {body,reservedMicros}=blueprintRequest(sel,run.input as BlueprintInput,run.results,section);
  const key=await loadOfficeModelKey(userId,sel);
  const attempt=await reserveBlueprint(userId,actorId,id,section,sel,reservedMicros);
  const reply=await requestOfficeInterpretation({selection:sel,key,body}).catch(()=>({outcome:'unknown' as const,reason:'Provider outcome unconfirmed. Usage remains reserved.'}));
  if(reply.outcome==='unknown'||!('costMicros' in reply)||reply.costMicros===undefined) {
    const held=reply.outcome==='unknown'||reply.outcome==='ok';
    await settleBlueprint(userId,attempt,{state:held?'HELD_UNCERTAIN':'RELEASED'});
    throw new InputError(reply.reason||'Could not confirm model usage. Review the saved blueprint.',502);
  }
  const result=reply.outcome==='ok'?blueprintResult(section,reply.value,run.results):null;
  await settleBlueprint(userId,attempt,{state:'SETTLED',inputTokens:reply.inputTokens,outputTokens:reply.outputTokens,costMicros:reply.costMicros},result??undefined);
  if(!result)throw new InputError(reply.reason||'The model did not return a valid section. Your other sections are saved. Check model usage before retrying.',502);
  return {section,result,costMicros:reply.costMicros};
}
