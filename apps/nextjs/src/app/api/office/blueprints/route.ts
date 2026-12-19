import { getAuthenticatedUser, getSignedInUser } from '@/lib/auth';
import { errorResponse } from '@/lib/api';
import { officeAccess, officeRequest, officeResponse } from '@/lib/officeAccess';
import { collectBlueprintEvidence, type BlueprintEvidenceSelection } from '@/lib/officeBlueprintEvidence';
import { collectBlueprintPages } from '@/lib/officeBlueprintPages';
import { runBlueprintSection } from '@/lib/officeBlueprintModel';
import { surfaces, type BlueprintInput } from '@/lib/officeBlueprint';
import { createBlueprint, getBlueprint, listBlueprints, type BlueprintRow } from '@stakeout/core/officeBlueprintStore';
import { validOfficeRequestKey } from '@stakeout/core/platformIdentity';
import { officeReportingPeriod } from '@stakeout/core/officeReporting';
import { InputError } from '@stakeout/core/grid';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 120;

async function account() {
  const user = await getAuthenticatedUser();
  const access = await officeAccess(user);
  if (!access.canAnalyze) throw new InputError(access.note, 403);
  return user;
}

function saved({ userId, actorId, ...run }: BlueprintRow) {
  return officeResponse({ run });
}

function runId(value: unknown) {
  if (!validOfficeRequestKey(value)) throw new InputError('Select a saved blueprint.');
  return value;
}

export async function GET(req: Request) {
  try {
    const user = await account();
    const id = new URL(req.url).searchParams.get('id');
    return id === null ? officeResponse({ runs: await listBlueprints(user.id) }) : saved(await getBlueprint(user.id, runId(id)));
  } catch (error) { return errorResponse(error); }
}

function readUrl(value: string, https = false) {
  if (!value) return '';
  try {
    const u = new URL(value);
    if (u.username || u.password || !(u.protocol === 'https:' || (!https && u.protocol === 'http:'))) throw new Error();
    u.hash = '';
    u.search = '';
    return u.href;
  } catch { throw new InputError(https ? 'Use full public HTTPS links for page inspection.' : 'Enter a full public website URL.'); }
}

export async function POST(req: Request) {
  try {
    const user = await account();
    const actor = await getSignedInUser();
    const body = await officeRequest(req);
    if (body.action === 'generate') {
      const id = runId(body.id);
      const section = body.section;
      if (body.confirmModel !== true || typeof section !== 'number' || !Number.isInteger(section) || section < 1 || section > 34)
        throw new InputError('Confirm a section and the selected model before running.');
      const run = await getBlueprint(user.id, id);
      if (section === 30 && !run.results[29]) throw new InputError('Generate the work orders before building the roadmap.', 409);
      if (section >= 33 && Array.from({ length: section - 1 }, (_, i) => i + 1).some(i => !run.results[i]))
        throw new InputError('Finish the earlier sections before the final checks and executive summary.', 409);
      const updated = await runBlueprintSection(run, actor.id, section, body);
      return officeResponse(updated);
    }
    if (body.action !== 'create' || !validOfficeRequestKey(body.requestKey)) throw new InputError('Start a new blueprint.');
    const field = (key: string, max = 300, multiline = false) => {
      const s = body[key] ?? '';
      if (typeof s !== 'string' || s.length > max || (multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f]/ : /[\x00-\x1f]/).test(s))
        throw new InputError('Check the ' + key + ' field (maximum ' + max + ' characters).');
      return s.trim();
    };
    const { from, to } = officeReportingPeriod({ from: body.from, to: body.to });
    const selection: BlueprintEvidenceSelection = {
      from, to, confirmSources: body.confirmSources === true,
      profileId: field('profileId',80) || undefined, locationId: field('locationId',200) || undefined,
      scanId: field('scanId',100) || undefined, conversationScanId: field('conversationScanId',96) || undefined,
      gscSiteUrl: field('gscSiteUrl',2000) || undefined, gaPropertyId: field('gaPropertyId',100) || undefined,
      pageUrl: readUrl(field('pageUrl',2048)) || undefined,
    };
    if ((selection.scanId || selection.conversationScanId || selection.profileId || selection.gscSiteUrl || selection.gaPropertyId) && !selection.confirmSources)
      throw new InputError('Confirm the selected sources belong together.');
    if (selection.pageUrl && !selection.gaPropertyId && !selection.gscSiteUrl) throw new InputError('Select a website property to use a page filter.');
    const selected = body.surfaces;
    const chosen = surfaces.filter(s => Array.isArray(selected) && selected.includes(s));
    if (!chosen.length) throw new InputError('Choose at least one search surface.');
    const inspect = body.inspect === true;
    const references = inspect ? field('references',3000,true).split(/\r?\n/).map(s => s.trim()).filter(Boolean).map(s => readUrl(s,true)) : [];
    if (references.length > 7) throw new InputError('Choose up to seven additional pages.');
    const website = readUrl(field('website',1024),inspect);
    const lat = field('latitude',32), lng = field('longitude',32);
    if (Boolean(lat) !== Boolean(lng) || (lat && (!Number.isFinite(Number(lat)) || Math.abs(Number(lat)) > 90 ||
        !Number.isFinite(Number(lng)) || Math.abs(Number(lng)) > 180)))
      throw new InputError('Provide a valid public latitude and longitude together or leave both blank.');
    const extras = {
      latitude: lat ? Number(lat) : null, longitude: lng ? Number(lng) : null,
      scope: field('scope',500), secondary: field('secondary',500,true), services: field('services',600,true),
      areas: field('areas',400,true), credentials: field('credentials',400,true), competitors: field('competitors',600,true),
      notes: field('notes',1200,true), gbpUrl: field('gbpUrl',1024), landing: readUrl(field('landing',1024)),
      address: field('address'), categories: field('categories'),
    };
    if (extras.gbpUrl) readUrl(extras.gbpUrl);
    const evidence = await collectBlueprintEvidence(user, selection);
    const business = field('business') || evidence.subject;
    const keyword = field('keyword') || evidence.keyword;
    if (!business || !keyword) throw new InputError('Provide a business name and primary query or choose a saved scan with both.');
    const site = website || evidence.website;
    const profilePage = evidence.listing?.website;
    if (!extras.landing && typeof profilePage === 'string') extras.landing = profilePage;
    // Include the precise GBP destination when it differs from the main website and room remains.
    if (inspect && extras.landing.startsWith('https://') && extras.landing !== site &&
        !references.includes(extras.landing) && references.length < 7) references.unshift(extras.landing);
    const pages = inspect ? await collectBlueprintPages(site, references) : [];
    if (inspect && !pages.length) throw new InputError('Include a public HTTPS website or reference to inspect.');
    const input: BlueprintInput = {
      ...extras, business, keyword, website: site, industry: field('industry') || evidence.industry,
      market: field('market') || evidence.market, surfaces: chosen, selection, inspect, evidence, pages,
    };
    return saved(await createBlueprint(user.id, actor.id, body.requestKey, input));
  } catch (error) { return errorResponse(error); }
}
