import { randomUUID } from 'node:crypto';
import { db } from '@stakeout/db';
import { InputError } from '@stakeout/core/grid';
import type { PlatformBinding } from '@stakeout/core/platformClients';
import type { OfficeGbpSourceOption } from '@stakeout/core/officeSpecialistTypes';

/** Call only after a source collector has authorized and verified the live listing identity. */
export async function bindOfficeGbpSource(userId:string,source:{profileId:string;locationId:string;placeId:string|null;subject:string}):Promise<PlatformBinding> {
  const sourceId=source.profileId+'|'+source.locationId;
  return db.$transaction(async tx=>{
    await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('stakeout-platform-client'),hashtext(${userId}))`;
    const existing=(await tx.$queryRaw<(PlatformBinding & {sourceKey:string|null})[]>`
      SELECT b.client_id AS "clientId",b.location_id AS "locationId",l.source_key AS "sourceKey"
      FROM platform_resource_bindings b LEFT JOIN platform_locations l
        ON l.user_id=b.user_id AND l.client_id=b.client_id AND l.id=b.location_id
      WHERE b.user_id=${userId} AND b.source_type='gbp' AND b.source_id=${sourceId}`)[0];
    const known=source.placeId ? (await tx.$queryRaw<{id:string;client_id:string}[]>`SELECT id,client_id FROM platform_locations WHERE user_id=${userId} AND source_key=${'google-place:'+source.placeId}`)[0] : null;
    if(existing) {
      if(source.placeId && existing.sourceKey?.startsWith('google-place:') && existing.sourceKey!=='google-place:'+source.placeId)
        throw new InputError('This Google listing now identifies a different place. Review its saved client mapping before assigning work.',409);
      if(known && known.client_id!==existing.clientId) throw new InputError('This Google listing has conflicting saved client mappings. Review its connection before assigning work.',409);
      return {clientId:existing.clientId,locationId:existing.locationId};
    }
    let clientId=known?.client_id;
    if(!clientId) {
      const identity=source.placeId?'google-place:'+source.placeId:'gbp:'+sourceId;
      clientId=(await tx.$queryRaw<{id:string}[]>`INSERT INTO platform_clients (id,user_id,identity_key,name) VALUES (${randomUUID()},${userId},${identity},${source.subject}) ON CONFLICT (user_id,identity_key) DO UPDATE SET identity_key=EXCLUDED.identity_key RETURNING id`)[0].id;
    }
    let locationId=known?.id??null;
    if(source.placeId && !locationId) {
      const row=(await tx.$queryRaw<{id:string;client_id:string}[]>`INSERT INTO platform_locations (id,user_id,client_id,source_key,kind,label) VALUES (${randomUUID()},${userId},${clientId},${'google-place:'+source.placeId},'google-place',${source.subject}) ON CONFLICT (user_id,source_key) DO UPDATE SET source_key=EXCLUDED.source_key RETURNING id,client_id`)[0];
      if(row.client_id!==clientId) throw new InputError('This listing needs an explicit client mapping before analysis.',409);
      locationId=row.id;
    }
    const saved=(await tx.$queryRaw<PlatformBinding[]>`INSERT INTO platform_resource_bindings (user_id,source_type,source_id,client_id,location_id) VALUES (${userId},'gbp',${sourceId},${clientId},${locationId}) ON CONFLICT (user_id,source_type,source_id) DO UPDATE SET source_id=EXCLUDED.source_id RETURNING client_id AS "clientId",location_id AS "locationId"`)[0];
    if(saved.clientId!==clientId) throw new InputError('This listing has conflicting client mappings.',409);
    return saved;
  });
}

export async function projectOfficeGbpBindings(userId:string,listings:OfficeGbpSourceOption[]):Promise<OfficeGbpSourceOption[]> {
  if(!listings.length)return [];
  const [bindings,placeLocations]=await Promise.all([
    db.$queryRaw<{source_id:string;client_id:string;location_id:string|null}[]>`SELECT source_id,client_id,location_id FROM platform_resource_bindings WHERE user_id=${userId} AND source_type='gbp'`,
    db.$queryRaw<{id:string;client_id:string;source_key:string}[]>`SELECT id,client_id,source_key FROM platform_locations WHERE user_id=${userId} AND source_key LIKE 'google-place:%'`,
  ]);
  const bySource=new Map(bindings.map(b=>[b.source_id,b]));
  const byPlace=new Map(placeLocations.map(loc=>[loc.source_key.slice('google-place:'.length),loc]));
  return listings.map(listing=>{
    const b=bySource.get(listing.profileId+'|'+listing.locationId);
    if(b)return {...listing,clientId:b.client_id,officeLocationId:b.location_id};
    const matched=listing.placeId?byPlace.get(listing.placeId):undefined;
    return {...listing,clientId:matched?.client_id??null,officeLocationId:matched?.id??null};
  });
}
