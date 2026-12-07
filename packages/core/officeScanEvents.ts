import { createHash, randomUUID } from 'node:crypto';
import type { GridScan, Prisma } from '@stakeout/db';
import { buildOfficeScanSnapshot, type OfficePinInput, type OfficeScanInput, type OfficeScanSnapshot } from './officeAnalysis';

const MAX_EVENT_BYTES = 2_000_000;
export const officeScanEventsEnabled = () => process.env.OFFICE_AUTOMATION_ENABLED === 'true';
export type OfficeScanEventProjection = {
  resultStatus: string; eligibility: 'READY'|'UNSUPPORTED'|'FAILED'; reason: string | null;
  snapshotJson: OfficeScanSnapshot | null; snapshotHash: string | null;
  resultIdentity: string; sourceCompletedAt: Date;
};
type FinalScan = Omit<OfficeScanInput,'pins'> & {campaignId:string;completedPins:number;failedPins:number};

/** The completion timestamp identifies a result generation, never a phone capture time. */
export function buildOfficeScanEventProjection(scan:FinalScan,pins:OfficePinInput[],frozenAt:string):OfficeScanEventProjection {
  const sourceCompletedAt = scan.completedAt ? new Date(scan.completedAt) : new Date(frozenAt);
  if(!Number.isFinite(sourceCompletedAt.getTime()))throw new Error('The scan finalization timestamp is invalid.');
  let eligibility:OfficeScanEventProjection['eligibility']='READY',reason:string|null=null,snapshotJson:OfficeScanSnapshot|null=null;
  if(scan.status==='FAILED'||scan.completedPins===0){eligibility='FAILED';reason='The scan finalized without completed capture evidence. No visibility brief can be created.';}
  else if(!['COMPLETED','PARTIAL'].includes(scan.status)){eligibility='UNSUPPORTED';reason='This terminal scan status is not supported by the verified Office workflow.';}
  else if(scan.totalPins>225||pins.length>225){eligibility='UNSUPPORTED';reason='This sampling plan exceeds the Office limit of 225 points. The completed phone scan is preserved.';}
  else{
    try {
      snapshotJson=buildOfficeScanSnapshot({...scan,pins},frozenAt);
      if(Buffer.byteLength(JSON.stringify(snapshotJson),'utf8')>MAX_EVENT_BYTES){snapshotJson=null;eligibility='UNSUPPORTED';reason='This evidence snapshot exceeds the Office size limit. The completed phone scan is preserved.';}
    }catch{
      eligibility='UNSUPPORTED';reason='This saved capture cannot be represented by the current Office evidence schema. The completed phone scan is preserved.';
    }
  }
  const snapshotHash=snapshotJson?.hash??null;
  const resultIdentity=createHash('sha256').update(JSON.stringify({scanId:scan.id,sourceCompletedAt:sourceCompletedAt.toISOString(),resultStatus:scan.status,completedPins:scan.completedPins,failedPins:scan.failedPins,snapshotHash})).digest('hex');
  return{resultStatus:scan.status,eligibility,reason,snapshotJson,snapshotHash,resultIdentity,sourceCompletedAt};
}

/**
 * Called only inside the phone scan's finalization transaction, after its terminal row update.
 * The existing GridScan row lock serializes monotonic revisions. This writes an internal event
 * and bounded dispatch intents only: no models, external calls, billing, public shares or jobs.
 * Database errors intentionally abort the same transaction so an event can never silently be
 * lost; the existing idempotent pin settlement can retry. Oversized/unsupported evidence is a
 * recorded gap and does not fail phone settlement.
 */
export async function recordOfficeScanFinalized(tx:Prisma.TransactionClient,scan:GridScan):Promise<string|null>{
  if(!officeScanEventsEnabled())return null;
  const locked=await tx.$queryRaw<{id:string}[]>`SELECT "id" FROM "GridScan" WHERE "id"=${scan.id} AND "userId"=${scan.userId} FOR UPDATE`;
  if(!locked.length)throw new Error('Office source scan is unavailable in this transaction.');
  // Project only receipt fields, rather than bringing operational bundles into the settlement.
  // The partial JSON below preserves the existing Office parser's boolean/unknown distinctions.
  const pins = scan.completedPins>0 && scan.totalPins<=225 ? await tx.$queryRaw<OfficePinInput[]>`
    SELECT "id","scanId","rowIdx","colIdx","lat","lng","city","stateCode","zip","status","rankFound","hasAiOverview","targetCitedInAi",
      LEFT(BTRIM("aiOverviewText"),1800) AS "aiOverviewText","aiCitations","topCompetitors","evidenceSha256",
      "videoUrl","dumpsTarUrl","metaJsonUrl",
      jsonb_build_object('finderShown',"proxyMeta"->'finderShown','rankFrom',"proxyMeta"->'rankFrom') AS "proxyMeta",
      jsonb_build_object('ai',jsonb_build_object('presence',jsonb_build_object(
        'status',"insights"#>'{ai,presence,status}','named',"insights"#>'{ai,presence,named}',
        'listingCitedAsSource',CASE WHEN jsonb_typeof("insights"#>'{ai,presence,listingCitedAsSource}')='object' THEN '{}'::jsonb ELSE "insights"#>'{ai,presence,listingCitedAsSource}' END,
        'listingInSources',"insights"#>'{ai,presence,listingInSources}',
        'websiteCited',"insights"#>'{ai,presence,websiteCited}','citedSites',"insights"#>'{ai,presence,citedSites}'
      ) || CASE WHEN ("insights"#>'{ai,presence}') ? 'featured' THEN jsonb_build_object('featured',CASE WHEN jsonb_typeof("insights"#>'{ai,presence,featured}')='object' THEN '{}'::jsonb ELSE "insights"#>'{ai,presence,featured}' END) ELSE '{}'::jsonb END)) AS "insights"
    FROM "GridPin" WHERE "scanId"=${scan.id} ORDER BY "rowIdx","colIdx" LIMIT 226` : [];
  const projection=buildOfficeScanEventProjection(scan,pins,new Date().toISOString());
  const id=randomUUID();
  const created=await tx.$queryRaw<{id:string}[]>`
    INSERT INTO "OfficeScanEvent" ("id","userId","scanId","campaignId","revision","resultIdentity","resultStatus","eligibility","snapshotJson","snapshotHash","reason","sourceCompletedAt","city","stateCode")
    SELECT ${id},${scan.userId},${scan.id},${scan.campaignId},COALESCE(MAX("revision"),0)+1,${projection.resultIdentity},${projection.resultStatus},${projection.eligibility},
      ${projection.snapshotJson?JSON.stringify(projection.snapshotJson):null}::jsonb,${projection.snapshotHash},${projection.reason},${projection.sourceCompletedAt},${scan.city},${scan.stateCode}
    FROM "OfficeScanEvent" WHERE "scanId"=${scan.id}
    ON CONFLICT ("scanId","resultIdentity") DO NOTHING RETURNING "id"`;
  const eventId=created[0]?.id??(await tx.$queryRaw<{id:string}[]>`SELECT "id" FROM "OfficeScanEvent" WHERE "scanId"=${scan.id} AND "resultIdentity"=${projection.resultIdentity}`)[0]?.id;
  if(!eventId)throw new Error('Office finalization event was not saved.');
  const rules=await tx.$queryRaw<{id:string;version:number}[]>`
    SELECT "id","version" FROM "OfficeAssignment" WHERE "userId"=${scan.userId} AND "campaignId"=${scan.campaignId} AND "active"=TRUE AND "activatedAt"<=${projection.sourceCompletedAt}`;
  for(const rule of rules)await tx.$executeRaw`
    INSERT INTO "OfficeAutoDispatch" ("id","ruleId","userId","eventId","ruleVersion","status") VALUES (${randomUUID()},${rule.id},${scan.userId},${eventId},${rule.version},'PENDING')
    ON CONFLICT ("ruleId","eventId") DO NOTHING`;
  return eventId;
}
