import { readOfficeProviderJson, readOfficeProviderRejection } from './officeModel';
import { getOfficeModelSettings, loadOfficeModelKey, resolveOfficeModelSelection, validOfficeApiKey, validOfficeModelSelection } from './officeModelStore';
import type { OfficeConnectionCheck, OfficeModelSelection } from './officeModelTypes';

const baseCheck = (selection: Pick<OfficeModelSelection,'provider'|'model'>) => ({
  provider:selection.provider,model:selection.model,checkedAt:new Date().toISOString(),inferenceTested:false as const,
});
const unsupportedProvider = (selection: Pick<OfficeModelSelection,'provider'|'model'>):OfficeConnectionCheck => ({
  ...baseCheck(selection),status:'blocked',reason:'Connection checks are currently available for Claude only. No provider request was sent.',
});

/** One bounded metadata GET. This path cannot generate text, spend inference allowance, or run scans. */
export async function requestOfficeModelConnection(input:{selection:OfficeModelSelection;key:string;signal?:AbortSignal},fetcher:typeof fetch=fetch):Promise<OfficeConnectionCheck>{
  const base=baseCheck(input.selection);
  if(input.selection.provider!=='anthropic')return unsupportedProvider(input.selection);
  if(!validOfficeModelSelection(input.selection))return{...base,status:'blocked',reason:'The saved model profile is not supported. No provider request was sent.'};
  // Known non-developer credential prefixes are not sent through the API-key transport.
  // OAuth can belong to several products; its prefix does not establish a subscription type.
  if(input.key.startsWith('sk-ant-oat01-'))return{...base,status:'blocked',reason:'This connection contains an OAuth access token. Office requires a Claude Developer API key for this connection. No provider request was sent.'};
  if(input.key.startsWith('sk-ant-admin01-'))return{...base,status:'blocked',reason:'This connection contains an Admin API key. Office requires a Claude Developer API key to access models. No provider request was sent.'};
  if(!validOfficeApiKey(input.key,'anthropic'))return{...base,status:'blocked',reason:'The saved credential is not a supported Claude API key. No provider request was sent.'};
  if(input.signal?.aborted)return{...base,status:'blocked',reason:'The connection check stopped before contacting Claude.'};
  const signal=AbortSignal.any([AbortSignal.timeout(10_000),...(input.signal?[input.signal]:[])]);
  let response:Response;
  try{
    response=await fetcher(`https://api.anthropic.com/v1/models/${encodeURIComponent(input.selection.model)}`,{
      method:'GET',redirect:'error',cache:'no-store',signal,
      headers:{Accept:'application/json','x-api-key':input.key,'anthropic-version':'2023-06-01',...(input.selection.anthropic?{'anthropic-workspace-id':input.selection.anthropic.workspaceId}:{})},
    });
  }catch{return{...base,status:'unavailable',reason:'The Claude connection check could not complete. No inference request was sent.'};}
  if(!response.ok){
    const reply=await readOfficeProviderRejection(response,'anthropic');
    const unavailable=reply.outcome==='unknown'||reply.outcome==='retry';
    return{...base,status:unavailable?'unavailable':reply.outcome==='blocked'?'blocked':'failed',
      // An inference-oriented error must not claim a reservation or scheduled retry for this free metadata check.
      reason:unavailable?'Claude could not complete the connection check right now. No automatic retry or inference request was sent.':reply.reason??'Claude rejected this connection check. No inference request was sent.',
      ...(reply.providerError?{providerError:reply.providerError}:{}),
    };
  }
  let body:unknown;
  try{body=await readOfficeProviderJson(response);}catch{return{...base,status:'unavailable',reason:'Claude returned an unreadable model response. Access could not be confirmed; no inference request was sent.'};}
  if(!body||typeof body!=='object'||Array.isArray(body)||(body as {type?:unknown}).type!=='model'||(body as {id?:unknown}).id!==input.selection.model)return{...base,status:'failed',reason:'Claude returned unexpected model metadata. Access could not be confirmed; no inference request was sent.'};
  return{...base,status:'accessible',reason:'The saved Claude connection can access the selected model. This check did not test generation or available credit.'};
}

/** Caller must authorize the account owner. Resolve the current saved connection; never accept a browser-supplied key or endpoint here. */
export async function checkOfficeModelConnection(userId:string):Promise<OfficeConnectionCheck>{
  const settings=await getOfficeModelSettings(userId);
  if(settings.provider!=='anthropic')return unsupportedProvider(settings);
  let selection:OfficeModelSelection,key='';
  try{
    selection=await resolveOfficeModelSelection(userId);
    if(selection.provider!=='anthropic')return unsupportedProvider(selection);
    key=await loadOfficeModelKey(userId,selection);
  }catch{return{...baseCheck(settings),status:'blocked',reason:'The saved Claude connection is unavailable. Review its settings before checking again.'};}
  try{return await requestOfficeModelConnection({selection,key});}finally{key='';}
}
