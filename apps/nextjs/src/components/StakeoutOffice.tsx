'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowRight, ArrowUpRight, Building2, Check, CheckCheck, ChevronRight, CircleHelp,
  Clock3, ExternalLink, FileCheck2, FileText, Fingerprint, FolderOpen,
  Loader2, LockKeyhole, MapPin, Monitor, Pause, Play, RefreshCw, Search, Settings2, ShieldCheck,
  Sparkles, TriangleAlert, X,
} from 'lucide-react';
import { clientKey } from '@stakeout/core/clientNames';
import type { OfficeWorkOrder, OfficeWorkOrderDetail, OfficeWorkerHealth } from '@stakeout/core/officeTypes';
import type { OfficeAnalysisReport, OfficeEvidence } from '@stakeout/core/officeAnalysis';
import { officeSpecialistLabel, type OfficeRole } from '@stakeout/core/officeSpecialistTypes';
import { OFFICE_MODEL_VALIDATION_LABELS, sanitizeOfficeModelValidation, type OfficeModelValidationPath } from '@stakeout/core/officeModelTypes';
import OfficeModelSettings, { officeModelMoney, type OfficeModelSettingsValue } from './OfficeModelSettings';
import OfficeAutomationPanel from './OfficeAutomationPanel';
import OfficeSpecialistWorkspace, { OfficeSpecialistReportView, type OfficeSpecialistRequest, type OfficeSpecialistSources } from './OfficeSpecialistWorkspace';
import OfficeExperience from './office3d/OfficeExperience';
import { deriveOfficePresentation, officeListingInClient, officeListingKey, officeOrderInClient, officeOrderNeedsAttention, officeOrderRole, officeScanInClient, officeSourceClientKey } from './office3d/officePresentation';
import type { OfficeDeskId } from './office3d/types';
import styles from './StakeoutOffice.module.css';

type ScanOption = {
  id: string; campaignId?: string | null; targetBusiness: string; client: string; keyword: string; status: string;
  targetType: string; createdAt: string; completedPins: number; totalPins: number;
  city?: string; stateCode?: string;
  clientId?: string | null; locationId?: string | null;
};
type OfficeInventory = {
  scans: ScanOption[];
  orders: OfficeWorkOrder[];
  worker: OfficeWorkerHealth;
  capabilities: { canAnalyze: boolean; note?: string };
};
type EvidenceResponse = { evidence: OfficeEvidence; recordingUrl?: string | null; recordingNote?: string };

const RUNNING = new Set(['QUEUED', 'RUNNING']);
const FINISHED = new Set(['COMPLETED', 'COMPLETED_WITH_GAPS']);
const STATUS: Record<string, string> = {
  QUEUED: 'Queued', RUNNING: 'Working', COMPLETED: 'Brief ready', COMPLETED_WITH_GAPS: 'Ready · gaps noted',
  FAILED: 'Needs attention', CANCELLED: 'Cancelled',
};
const SURFACES: Record<string, string> = {
  mobile_chrome: 'Google mobile search', mobile_google: 'Google app', mobile_maps: 'Google Maps',
  mobile_apple: 'Apple Maps', desktop_aimode: 'AI Mode',
};
const date = (value: string | null | undefined) => value && Number.isFinite(new Date(value).getTime())
  ? new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' }) : 'Date unavailable';
const when = (value: string | null | undefined) => value && Number.isFinite(new Date(value).getTime())
  ? new Date(value).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Time unavailable';
const known = (value: boolean | null) => value === true ? 'Yes' : value === false ? 'No' : 'Not established';
const statusTone = (status: string) => FINISHED.has(status) ? 'good' : status === 'FAILED' ? 'bad' : RUNNING.has(status) ? 'active' : 'neutral';
const validationField = (path: OfficeModelValidationPath) => {
  if (path === '$') return 'Answer';
  if (path === 'findings') return 'Findings';
  const match = /^findings\[([0-3])\](?:\.(\w+))?$/.exec(path);
  const fields: Record<string, string> = { title: 'Title', interpretation: 'Interpretation', recommendedAction: 'Proposed next step', evidencePinIds: 'Pin citations', observationIds: 'Observation citations' };
  return match ? `Finding ${Number(match[1]) + 1}${match[2] ? ' · ' + fields[match[2]] : ''}` : 'Answer';
};

async function readJson<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof body.error === 'string' ? body.error : `The request could not be completed (${response.status}).`);
  return body as T;
}

export default function StakeoutOffice() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const selectedClient = searchParams.get('officeClient') || searchParams.get('client') || '';
  const [inventory, setInventory] = useState<OfficeInventory | null>(null);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');
  const [detailError, setDetailError] = useState('');
  const [refreshing, setRefreshing] = useState(false);
  const [scanId, setScanId] = useState('');
  const [baselineId, setBaselineId] = useState('');
  const [activeId, setActiveId] = useState('');
  const [detail, setDetail] = useState<OfficeWorkOrderDetail | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [evidence, setEvidence] = useState<OfficeEvidence | null>(null);
  const [detailRevision, setDetailRevision] = useState(0);
  const [addAi, setAddAi] = useState(false);
  const [modelSettingsOpen, setModelSettingsOpen] = useState(false);
  const [modelSettings, setModelSettings] = useState<OfficeModelSettingsValue | null>(null);
  const [modelCanManage, setModelCanManage] = useState(false);
  const [modelLoading, setModelLoading] = useState(false);
  const [modelError, setModelError] = useState('');
  const [presentationTime, setPresentationTime] = useState(() => Date.now());
  const [assignmentRole, setAssignmentRole] = useState<OfficeRole>('visibility');
  const [orderRole, setOrderRole] = useState<OfficeRole | 'all'>('all');
  const [specialistSources, setSpecialistSources] = useState<OfficeSpecialistSources | null>(null);
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const [sourcesError, setSourcesError] = useState('');
  const specialistRequest = useRef<AbortController | null>(null);
  const inventoryRequest = useRef<AbortController | null>(null);
  const pendingCreatedOrders = useRef(new Map<string, OfficeWorkOrder>());
  const createdSelection = useRef<{ id: string; scope: number } | null>(null);
  const mounted = useRef(true);
  const clientScope = useRef({ key: selectedClient, revision: 0 });
  if (clientScope.current.key !== selectedClient) {
    clientScope.current = { key: selectedClient, revision: clientScope.current.revision + 1 };
  }
  const modelRequest = useRef<AbortController | null>(null);
  const requestKey = useRef<{ input: string; key: string } | null>(null);
  const formRef = useRef<HTMLElement>(null);
  const workRef = useRef<HTMLElement>(null);
  const needsYouRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const update = () => { if (!document.hidden) setPresentationTime(Date.now()); };
    const timer = setInterval(update, 15_000);
    document.addEventListener('visibilitychange', update);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', update); };
  }, []);

  const loadInventory = useCallback(async (force = false) => {
    if (!mounted.current || (inventoryRequest.current && !force)) return;
    inventoryRequest.current?.abort();
    const controller = new AbortController();
    inventoryRequest.current = controller;
    const isCurrent = () => mounted.current && !controller.signal.aborted && inventoryRequest.current === controller;
    setRefreshing(true);
    try {
      const data = await readJson<OfficeInventory>(await fetch('/api/office', { cache: 'no-store', signal: controller.signal }));
      if (!isCurrent()) return;
      if (!Array.isArray(data.scans) || !Array.isArray(data.orders) || !data.worker || !data.capabilities) throw new Error('Office returned an incomplete workspace. Please try again.');
      // A newly admitted assignment stays visible until a fresh inventory acknowledges it.
      for (const order of data.orders) pendingCreatedOrders.current.delete(order.id);
      setInventory({ ...data, orders: [...pendingCreatedOrders.current.values(), ...data.orders] });
      setLoadError('');
    } catch (error) {
      if (isCurrent()) setLoadError(error instanceof Error ? error.message : 'Office could not be loaded.');
    } finally {
      if (inventoryRequest.current === controller) {
        inventoryRequest.current = null;
        if (mounted.current && !controller.signal.aborted) setRefreshing(false);
      }
    }
  }, []);

  const loadModelSettings = useCallback(async () => {
    if (modelRequest.current) return;
    const controller = new AbortController(); modelRequest.current = controller;
    setModelLoading(true);
    try {
      const data = await readJson<{ settings: OfficeModelSettingsValue; canManage: boolean }>(await fetch('/api/office/model-settings', { cache: 'no-store', signal: controller.signal }));
      if (!data.settings || !Array.isArray(data.settings.providers)) throw new Error('Model settings are incomplete. Please try again.');
      if (!controller.signal.aborted) { setModelSettings(data.settings); setModelCanManage(data.canManage === true); setModelError(''); }
    } catch (error) { if (!controller.signal.aborted) setModelError(error instanceof Error ? error.message : 'Model settings could not be loaded.'); }
    finally { if (modelRequest.current === controller) modelRequest.current = null; if (!controller.signal.aborted) setModelLoading(false); }
  }, []);

  const loadSpecialistSources = useCallback(async (force = false) => {
    if (!mounted.current || (specialistRequest.current && !force)) return;
    specialistRequest.current?.abort();
    const controller = new AbortController(); specialistRequest.current = controller;
    const current = () => mounted.current && !controller.signal.aborted && specialistRequest.current === controller;
    setSourcesLoading(true);
    try {
      const data = await readJson<OfficeSpecialistSources>(await fetch('/api/office/specialists', { cache: 'no-store', signal: controller.signal }));
      if (!current()) return;
      if (!Array.isArray(data.listings) || !data.google || !Array.isArray(data.google.sites) || !Array.isArray(data.google.properties) || !data.defaultPeriod) throw new Error('Connected sources are incomplete. Refresh sources to try again.');
      setSpecialistSources(data); setSourcesError('');
    } catch (error) { if (current()) setSourcesError(error instanceof Error ? error.message : 'Connected sources are unavailable.'); }
    finally { if (specialistRequest.current === controller) { specialistRequest.current = null; if (mounted.current && !controller.signal.aborted) setSourcesLoading(false); } }
  }, []);

  useEffect(() => { if (assignmentRole !== 'visibility' && !specialistSources && !sourcesError) void loadSpecialistSources(); }, [assignmentRole, specialistSources, sourcesError, loadSpecialistSources]);
  useEffect(() => () => { specialistRequest.current?.abort(); }, []);

  useEffect(() => {
    if (inventory?.capabilities.canAnalyze) void loadModelSettings();
  }, [inventory?.capabilities.canAnalyze, loadModelSettings]);
  useEffect(() => () => { modelRequest.current?.abort(); }, []);

  useEffect(() => {
    mounted.current = true;
    void loadInventory();
    const refresh = () => { if (!document.hidden) void loadInventory(); };
    const timer = setInterval(refresh, 10_000);
    document.addEventListener('visibilitychange', refresh);
    return () => { mounted.current = false; clearInterval(timer); document.removeEventListener('visibilitychange', refresh); inventoryRequest.current?.abort(); inventoryRequest.current = null; };
  }, [loadInventory]);

  useEffect(() => {
    if (!activeId) { setDetail(null); return; }
    let stopped = false;
    let controller: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let pending = false;
    setDetail((previous) => previous?.id === activeId ? previous : null);
    setEvidence(null);
    setDetailError('');
    const load = async () => {
      if (stopped || pending || document.hidden) return;
      pending = true;
      controller = new AbortController();
      let again = true;
      try {
        const { order } = await readJson<{ order: OfficeWorkOrderDetail }>(await fetch(`/api/office/${encodeURIComponent(activeId)}`, { cache: 'no-store', signal: controller.signal }));
        if (!order || order.id !== activeId) throw new Error('That assignment could not be loaded.');
        if (!stopped) { setDetail(order); setDetailError(''); }
        again = RUNNING.has(order.status) || Boolean(order.actions?.some(action => action.status === 'RUNNING'));
      } catch (error) {
        if (!stopped && !controller.signal.aborted) setDetailError(error instanceof Error ? error.message : 'Assignment details are unavailable.');
      } finally {
        pending = false;
        if (!stopped && again) timer = setTimeout(() => { void load(); }, 4000);
      }
    };
    const visible = () => { if (!document.hidden) { if (timer) clearTimeout(timer); void load(); } };
    void load();
    document.addEventListener('visibilitychange', visible);
    return () => { stopped = true; if (timer) clearTimeout(timer); controller?.abort(); document.removeEventListener('visibilitychange', visible); };
  }, [activeId, detailRevision]);

  const clients = useMemo(() => {
    const unique = new Map<string, string>();
    for (const scan of inventory?.scans ?? []) unique.set(officeSourceClientKey(scan), scan.client || scan.targetBusiness);
    const legacySelection = inventory?.scans.find(scan => clientKey(scan.client || scan.targetBusiness) === selectedClient);
    if (legacySelection && !unique.has(selectedClient)) unique.set(selectedClient, legacySelection.client || legacySelection.targetBusiness);
    for (const listing of specialistSources?.listings ?? []) {
      const key = listing.clientId ? officeSourceClientKey(listing) : officeListingKey(listing);
      if (!unique.has(key)) unique.set(key, listing.clientId ? listing.name : `${listing.name} · ${listing.locationId.split('/').at(-1)}`);
      if (selectedClient === officeListingKey(listing)) unique.set(selectedClient, listing.name);
    }
    for (const order of inventory?.orders ?? []) {
      const key = officeSourceClientKey(order);
      if (key && !unique.has(key)) unique.set(key, order.targetBusiness);
    }
    return [...unique].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name));
  }, [inventory?.scans, inventory?.orders, specialistSources?.listings, selectedClient]);
  const scans = useMemo(() => (inventory?.scans ?? []).filter(scan => officeScanInClient(scan, selectedClient, specialistSources?.listings)), [inventory?.scans, selectedClient, specialistSources?.listings]);
  const listings = useMemo(() => (specialistSources?.listings ?? []).filter(listing => officeListingInClient(listing, selectedClient, inventory?.scans)), [specialistSources?.listings, inventory?.scans, selectedClient]);
  const selectedScan = scans.find((scan) => scan.id === scanId) ?? scans[0] ?? null;
  const actualScanId = selectedScan?.id ?? '';
  const baselines = useMemo(() => scans.filter((scan) => scan.id !== actualScanId && scan.targetBusiness === selectedScan?.targetBusiness && scan.keyword === selectedScan?.keyword && scan.targetType === selectedScan?.targetType && new Date(scan.createdAt).getTime() < new Date(selectedScan.createdAt).getTime()), [scans, actualScanId, selectedScan]);
  const actualBaselineId = baselines.some((scan) => scan.id === baselineId) ? baselineId : '';
  // Every view uses the same freshest record, including the attention destination.
  // A detail response can update an existing scoped order, never add one to the view.
  const orders = useMemo(() => (inventory?.orders ?? []).filter(order => officeOrderInClient(order, selectedClient, inventory?.scans ?? []))
    .map((order) => detail?.id === order.id && new Date(detail.updatedAt).getTime() >= new Date(order.updatedAt).getTime() ? detail : order),
  [inventory?.orders, inventory?.scans, selectedClient, detail]);
  const visibleOrders = useMemo(() => orders.filter(order => orderRole === 'all' || officeOrderRole(order) === orderRole), [orders, orderRole]);
  const activeOrder = visibleOrders.find((order) => order.id === activeId) ?? null;
  const attentionOrders = orders.filter(officeOrderNeedsAttention);
  const workerOnline = inventory?.worker.state === 'available';
  const canAnalyze = inventory?.capabilities.canAnalyze === true;
  const selectedModelProvider = modelSettings?.providers.find((provider) => provider.id === modelSettings.provider);
  const canUseAi = Boolean(modelSettings?.ready && workerOnline && inventory?.worker.supportsModelInterpretation
    && (modelSettings.provider !== 'google' || inventory?.worker.supportsGoogleCloud)
    && (modelSettings.provider !== 'anthropic' || !modelSettings.anthropic || inventory?.worker.supportsClaudeWorkspace));
  const presentation = useMemo(() => deriveOfficePresentation({
    orders,
    worker: inventory?.worker ?? null,
    loaded: Boolean(inventory),
    canAnalyze,
    loadError,
    now: presentationTime,
  }), [orders, inventory, canAnalyze, loadError, presentationTime]);
  const deskPresentations = useMemo(() => Object.fromEntries((['visibility', 'gbp', 'reporting'] as const).map(role => [role, deriveOfficePresentation({
    orders, worker: inventory?.worker ?? null, loaded: Boolean(inventory), canAnalyze, loadError, role, now: presentationTime,
  })])) as Record<OfficeDeskId, ReturnType<typeof deriveOfficePresentation>>, [orders, inventory, canAnalyze, loadError, presentationTime]);

  useEffect(() => {
    const created = createdSelection.current?.scope === clientScope.current.revision ? createdSelection.current : null;
    // A previous render's selection effect must not undo a just-completed POST.
    if (created && !pendingCreatedOrders.current.has(created.id) && visibleOrders.some((order) => order.id === created.id)) createdSelection.current = null;
    if (inventory) setActiveId((current) => current === created?.id || visibleOrders.some((order) => order.id === current) ? current : visibleOrders[0]?.id ?? '');
    // The client selector changes which saved assignments are visible, never their ownership.
  }, [selectedClient, inventory, visibleOrders]);

  useEffect(() => {
    if (detail?.executionMode === 'ai-assisted' && ['succeeded', 'blocked', 'failed', 'unknown'].includes(detail.modelStatus)) void loadModelSettings();
  }, [detail?.id, detail?.modelStatus, detail?.executionMode, loadModelSettings]);

  function changeClient(value: string) {
    if (value !== selectedClient) { clientScope.current.revision++; createdSelection.current = null; }
    const params = new URLSearchParams(searchParams.toString());
    if (value.startsWith('office-client:') || value.startsWith('office-listing:')) {
      const scan = inventory?.scans.find(item => officeSourceClientKey(item) === value);
      const listing = specialistSources?.listings.find(item => officeListingKey(item) === value || (item.clientId && officeSourceClientKey(item) === value));
      const name = scan?.client || scan?.targetBusiness || listing?.name || clients.find(item => item.key === value)?.name;
      params.set('officeClient', value);
      if (name) params.set('client', clientKey(name)); else params.delete('client');
    } else {
      params.delete('officeClient');
      value ? params.set('client', value) : params.delete('client');
    }
    setScanId(''); setBaselineId(''); setActionError('');
    router.replace('/office' + (params.toString() ? '?' + params.toString() : ''), { scroll: false });
  }

  function changeRole(role: OfficeRole) {
    if (role !== assignmentRole || role !== orderRole) { clientScope.current.revision++; createdSelection.current = null; }
    setAssignmentRole(role); setOrderRole(role); setActionError('');
    if (role !== 'visibility' && !specialistSources) void loadSpecialistSources();
  }

  function changeOrderRole(role: OfficeRole | 'all') {
    if (role !== orderRole) { clientScope.current.revision++; createdSelection.current = null; }
    setOrderRole(role); setActionError('');
  }

  async function assign(event: React.FormEvent) {
    event.preventDefault();
    if (!actualScanId || submitting || !canAnalyze || (addAi && !canUseAi)) return;
    setSubmitting(true); setActionError('');
    const submittedScope = clientScope.current.revision;
    const analysisMode = addAi ? 'ai-assisted' : 'verified';
    const input = JSON.stringify([actualScanId, actualBaselineId, analysisMode, addAi ? {
      provider: modelSettings?.provider, fundingMode: modelSettings?.fundingMode, model: modelSettings?.model,
      google: modelSettings?.google ?? null, anthropic: modelSettings?.anthropic ?? null,
    } : null]);
    if (!requestKey.current || requestKey.current.input !== input) requestKey.current = { input, key: crypto.randomUUID() };
    try {
      const { order } = await readJson<{ order: OfficeWorkOrder }>(await fetch('/api/office', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scanId: actualScanId, ...(actualBaselineId ? { baselineScanId: actualBaselineId } : {}), analysisMode, requestKey: requestKey.current.key }),
      }));
      if (!order?.id) throw new Error('Office did not return an assignment. Retry to check the same request.');
      if (!mounted.current) return;
      requestKey.current = null;
      pendingCreatedOrders.current.set(order.id, order);
      setInventory((current) => current ? { ...current, orders: [order, ...current.orders.filter((item) => item.id !== order.id)] } : current);
      // Finishing a request from an earlier client view must not steal the new selection.
      if (clientScope.current.revision === submittedScope) {
        createdSelection.current = { id: order.id, scope: submittedScope };
        setOrderRole('visibility');
        setActiveId(order.id);
        setDetailRevision((value) => value + 1);
      }
      await loadInventory(true);
    } catch (error) {
      if (mounted.current && clientScope.current.revision === submittedScope) setActionError(error instanceof Error ? error.message : 'The assignment could not be created.');
    } finally { if (mounted.current) setSubmitting(false); }
  }

  async function assignSpecialist(selection: OfficeSpecialistRequest): Promise<boolean> {
    if (submitting || !canAnalyze) return false;
    const submittedScope = clientScope.current.revision;
    setSubmitting(true); setActionError('');
    try {
      const { order } = await readJson<{ order: OfficeWorkOrder }>(await fetch('/api/office/specialists', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(selection),
      }));
      if (!order?.id || officeOrderRole(order) !== selection.specialist) throw new Error('Office did not return the requested specialist assignment. Retry to check the same request.');
      if (!mounted.current) return true;
      pendingCreatedOrders.current.set(order.id, order);
      setInventory(current => current ? { ...current, orders: [order, ...current.orders.filter(item => item.id !== order.id)] } : current);
      if (clientScope.current.revision === submittedScope) {
        createdSelection.current = { id: order.id, scope: submittedScope };
        setOrderRole(selection.specialist); setActiveId(order.id); setDetailRevision(value => value + 1);
      }
      await loadInventory(true);
      return true;
    } catch (error) {
      if (mounted.current && clientScope.current.revision === submittedScope) setActionError(error instanceof Error ? error.message : 'The specialist assignment could not be created.');
      return false;
    } finally { if (mounted.current) setSubmitting(false); }
  }

  async function cancel() {
    if (!activeOrder || cancelling) return;
    const submittedScope = clientScope.current.revision;
    setCancelling(true); setActionError('');
    try {
      await readJson(await fetch(`/api/office/${encodeURIComponent(activeOrder.id)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'cancel' }) }));
      setDetailRevision((value) => value + 1);
      await loadInventory(true);
    } catch (error) { if (mounted.current && clientScope.current.revision === submittedScope) setActionError(error instanceof Error ? error.message : 'The assignment could not be cancelled.'); }
    finally { if (mounted.current) setCancelling(false); }
  }

  function openAssignmentForm(role?: OfficeRole) {
    if (role) changeRole(role);
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    requestAnimationFrame(() => {
      formRef.current?.scrollIntoView({ behavior, block: 'center' });
      formRef.current?.querySelector('select')?.focus({ preventScroll: true });
    });
  }

  function openSavedWork(orderId?: string, role?: OfficeRole) {
    const order = orderId ? orders.find(item => item.id === orderId) : null;
    if (role || order) changeOrderRole(role ?? officeOrderRole(order!));
    if (order) setActiveId(order.id);
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    workRef.current?.scrollIntoView({ behavior, block: 'start' });
    workRef.current?.focus({ preventScroll: true });
  }

  function openNeedsYou() {
    const behavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
    needsYouRef.current?.scrollIntoView({ behavior, block: 'center' });
    needsYouRef.current?.focus({ preventScroll: true });
  }

  return (
    <div className={styles.office}>
      <div className={styles.container}>
        <header className={styles.header}>
          <div className={styles.eyebrow}><Building2 size={13} /> Stakeout Search <ChevronRight size={10} /> Office <span className={styles.beta}>Beta</span></div>
          <div className={styles.headerActions}>
            <button type="button" className={styles.button} onClick={() => { setModelSettingsOpen(true); void loadModelSettings(); }}><Settings2 size={12} /> Model settings</button>
            <Link href="/office-demo" className={styles.button}><Play size={12} /> Watch the guided demo <ArrowUpRight size={12} /></Link>
            <button type="button" onClick={() => { void loadInventory(); setDetailRevision((value) => value + 1); }} className={styles.iconButton} aria-label="Refresh Office" disabled={refreshing}><RefreshCw size={14} className={refreshing ? styles.spin : undefined} /></button>
          </div>
        </header>

        {loadError && <div className={`${styles.notice} ${styles.error}`} role="alert"><TriangleAlert size={15} /><span>{loadError}{inventory ? ' Showing the last loaded workspace.' : ''}</span><button type="button" onClick={() => void loadInventory()}>Try again</button></div>}
        {inventory && !canAnalyze && <div className={styles.notice}><LockKeyhole size={15} /><span>{inventory.capabilities.note || 'Stakeout Office beta access is not enabled for this account yet. Your existing clients and scan reports are still available.'}</span></div>}
        {inventory && !workerOnline && canAnalyze && <div className={styles.notice}><Clock3 size={15} /><span>The team is waiting for its background connection. Assignments stay saved in the queue.{inventory.worker.heartbeatAt ? ` Last connected ${when(inventory.worker.heartbeatAt)}.` : ' No worker heartbeat has been received yet.'}</span></div>}

        <OfficeExperience presentation={presentation} deskPresentations={deskPresentations} clients={clients} selectedClient={selectedClient} canAssign={canAnalyze} onClientChange={changeClient} onAssign={openAssignmentForm} onOpenWork={openSavedWork} onOpenNeedsYou={openNeedsYou} onRoleOpen={changeRole} />

        <div className={styles.workspace}>
          <div className={styles.main}>
            <section ref={workRef} tabIndex={-1} className={`${styles.panel} ${styles.workPanel}`} aria-labelledby="office-work-title">
              <div className={styles.panelHeader}><h2 id="office-work-title" className={styles.panelTitle}><FolderOpen size={14} /> Assignments <span className={styles.count}>{visibleOrders.length}</span></h2><span className={styles.helper}>{orderRole === 'all' ? 'Your specialist team' : officeSpecialistLabel(orderRole)}</span></div>
              <div className={styles.roleTabs} role="group" aria-label="Filter saved assignments by specialist">{(['all', 'visibility', 'gbp', 'reporting'] as const).map(role => <button key={role} type="button" aria-pressed={orderRole === role} onClick={() => changeOrderRole(role)}>{role === 'all' ? 'All work' : role === 'visibility' ? 'Visibility' : role === 'gbp' ? 'GBP' : 'Reporting'}<span>{role === 'all' ? orders.length : orders.filter(order => officeOrderRole(order) === role).length}</span></button>)}</div>
              {!inventory && !loadError ? <div className={styles.loading}><Loader2 size={15} className={styles.spin} /> Opening your workspace…</div> : !visibleOrders.length ? (
                <div className={styles.empty}><div className={styles.emptyIcon}><FileCheck2 size={23} /></div><h3>{orderRole === 'all' ? 'Your first brief starts here.' : `No saved ${orderRole === 'gbp' ? 'GBP' : orderRole} work yet.`}</h3><p>{orderRole === 'gbp' ? 'Choose a connected listing. The specialist prepares a sourced brief and drafts you can review before publication.' : orderRole === 'reporting' ? 'Choose a client source and a reporting period. Your private report will show verified metrics and coverage notes.' : 'Choose a specialist and an authorized source. Completed assignments and their supporting evidence appear here.'}</p><button type="button" className={styles.button} onClick={() => openAssignmentForm(orderRole === 'all' ? assignmentRole : orderRole)}><ArrowRight size={12} /> Give an assignment</button></div>
              ) : (
                <div className={styles.workArea}>
                  <div className={styles.orderList} aria-label="Saved assignments">
                    {visibleOrders.map((order) => <button key={order.id} type="button" className={`${styles.orderButton} ${activeId === order.id ? styles.orderSelected : ''}`} aria-pressed={activeId === order.id} onClick={() => setActiveId(order.id)}><span className={styles.orderRole}>{officeSpecialistLabel(officeOrderRole(order))}</span><span className={styles.orderTitle}>{order.targetBusiness}</span><span className={styles.orderQuery}>{officeOrderRole(order) === 'visibility' ? order.keyword : order.title}</span><span className={styles.status} data-tone={statusTone(order.status)}>{order.status === 'RUNNING' && !workerOnline ? 'Recovering connection' : STATUS[order.status] ?? order.status}</span><span className={styles.orderTime}>{when(order.createdAt)}</span></button>)}
                  </div>
                  <div className={styles.workDetail}>
                    {detailError && <div className={`${styles.notice} ${styles.error}`} role="alert"><TriangleAlert size={14} /><span>{detailError}</span><button type="button" onClick={() => setDetailRevision((value) => value + 1)}>Retry</button></div>}
                    {!activeOrder ? <div className={styles.loading}>Choose an assignment.</div> : <>
                      <div className={styles.briefTop}><div><span className={styles.eyebrow}>{officeSpecialistLabel(officeOrderRole(activeOrder))}</span><h3 className={styles.briefTitle}>{activeOrder.targetBusiness}</h3><p className={styles.briefQuery}>{officeOrderRole(activeOrder) === 'visibility' ? `“${activeOrder.keyword}”` : activeOrder.title}{activeOrder.city ? ` · ${activeOrder.city}${activeOrder.stateCode ? ', ' + activeOrder.stateCode : ''}` : ''}</p><p className={styles.briefMeta}>Assigned {when(activeOrder.createdAt)} · Updated {when(activeOrder.updatedAt)}</p></div><span className={styles.status} data-tone={statusTone(activeOrder.status)}>{activeOrder.status === 'RUNNING' && !workerOnline ? 'Recovering connection' : STATUS[activeOrder.status]}</span></div>
                      {detail?.id !== activeId ? <div className={styles.loading}><Loader2 size={15} className={styles.spin} /> Loading saved work…</div> : detail.specialistReport ? <OfficeSpecialistReportView order={detail} report={detail.specialistReport} canApprove={canAnalyze} onActionChanged={() => setDetailRevision(value => value + 1)} /> : detail.report ? <Brief report={detail.report} snapshotHash={detail.snapshotHash} onEvidence={setEvidence} /> : <>
                        <div className={styles.timeline} aria-label="Assignment steps">
                          {detail.steps.map((step, index) => <div key={step.id} className={styles.step}><span className={styles.stepMark} data-state={step.status}>{step.status === 'SUCCEEDED' ? <Check size={12} /> : step.status === 'FAILED' ? <X size={11} /> : index + 1}</span><div className={styles.stepText}><strong>{step.label}</strong><small>{step.status === 'SUCCEEDED' ? `Saved ${when(step.completedAt)}` : step.status === 'RUNNING' ? workerOnline ? `Started ${when(step.startedAt)}` : 'Waiting for the worker to reconnect' : step.status === 'READY' ? 'Queued for the worker' : step.status === 'RETRY_WAIT' ? 'Waiting to retry this step' : step.status === 'CANCELLED' ? 'Cancelled' : step.lastError || 'Waiting for the previous step'}</small></div></div>)}
                        </div>
                        {detail.errorMessage && <div className={`${styles.notice} ${styles.error}`}><TriangleAlert size={14} /><span>{detail.errorMessage}</span></div>}
                        <p className={styles.progressNote}>{detail.progress.at(-1)?.message || 'The assignment is saved. Its progress will appear here.'}{RUNNING.has(detail.status) ? ' You can leave this page; the work continues in the background.' : ''}</p>
                      </>}
                      {detail?.id === activeId && detail.executionMode === 'ai-assisted' && <ModelInterpretation order={detail} onEvidence={setEvidence} onSettings={() => { setModelSettingsOpen(true); void loadModelSettings(); }} />}
                      {detail?.id === activeId && (detail.report || detail.specialistReport) && <details className={styles.limitations}><summary>Execution record · {detail.progress.length} events</summary><ul>{detail.progress.map((event) => <li key={event.id}><strong>{when(event.createdAt)}</strong> — {event.message}</li>)}</ul></details>}
                      {RUNNING.has(activeOrder.status) && <button type="button" className={styles.button} style={{ marginTop: 18 }} onClick={() => void cancel()} disabled={cancelling}>{cancelling ? <Loader2 size={12} className={styles.spin} /> : <Pause size={12} />} Cancel assignment</button>}
                    </>}
                  </div>
                </div>
              )}
            </section>
          </div>

          <aside className={styles.rail}>
            <section ref={formRef} className={`${styles.panel} ${styles.workPanel}`} aria-labelledby="office-assign-title">
              <div className={styles.panelHeader}><h2 id="office-assign-title" className={styles.panelTitle}><Sparkles size={14} /> Give an assignment</h2></div>
              <div className={styles.roleTabs} role="group" aria-label="Choose assignment specialist">{(['visibility', 'gbp', 'reporting'] as const).map(role => <button key={role} type="button" aria-pressed={assignmentRole === role} onClick={() => changeRole(role)}>{role === 'visibility' ? 'Visibility' : role === 'gbp' ? 'GBP' : 'Reporting'}</button>)}</div>
              {assignmentRole === 'visibility' ? <form onSubmit={assign} className={styles.form}>
                <label className={styles.field}><span className={styles.fieldLabel}>Client</span><select className={styles.select} value={selectedClient} onChange={(event) => changeClient(event.target.value)} aria-label="Assignment client"><option value="">All clients</option>{selectedClient && !clients.some((client) => client.key === selectedClient) && <option value={selectedClient}>Selected client</option>}{clients.map((client) => <option key={client.key} value={client.key}>{client.name}</option>)}</select></label>
                <label className={styles.field}><span className={styles.fieldLabel}>Completed scan</span><select className={styles.select} value={actualScanId} onChange={(event) => { setScanId(event.target.value); setBaselineId(''); setActionError(''); }} disabled={!scans.length} aria-label="Completed scan to review">{!scans.length && <option value="">{inventory ? 'No completed scans yet' : 'Loading scans…'}</option>}{scans.map((scan) => <option key={scan.id} value={scan.id}>{scan.keyword} · {date(scan.createdAt)} · {scan.targetBusiness}</option>)}</select></label>
                {selectedScan ? <div className={styles.scanMeta}><span><strong>{selectedScan.completedPins}/{selectedScan.totalPins}</strong> completed points<br />{SURFACES[selectedScan.targetType] ?? selectedScan.targetType}</span><span>{selectedScan.status === 'PARTIAL' ? 'Partial capture' : 'Saved capture'}<br /><Link href={`/scans/${encodeURIComponent(selectedScan.id)}`} target="_blank" className={styles.helper}>View source ↗</Link></span></div> : inventory && <p className={styles.helper}>Your existing completed scans appear here automatically. <Link href="/scans" style={{ textDecoration: 'underline' }}>Open Search</Link> to view your scan history.</p>}
                <details className={styles.details}><summary>Add a comparison baseline</summary><label className={styles.field}><span className={styles.fieldLabel}>Earlier scan</span><select className={styles.select} value={actualBaselineId} onChange={(event) => setBaselineId(event.target.value)} disabled={!baselines.length}><option value="">Single-scan review</option>{baselines.map((scan) => <option key={scan.id} value={scan.id}>{date(scan.createdAt)} · {scan.completedPins}/{scan.totalPins} points</option>)}</select><span className={styles.helper}>The analyst verifies compatible locations and measurements before reporting a change.</span></label></details>
                <div className={styles.modelChoice}>
                  <label className={styles.modelToggle}><input type="checkbox" checked={addAi} onChange={(event) => setAddAi(event.target.checked)} disabled={(!canUseAi && !addAi) || submitting} /><span><strong>Add AI interpretation</strong><small>Optional hypotheses and proposed next steps from selected receipts.</small></span><Sparkles size={14} /></label>
                  {canUseAi ? <p className={styles.modelDisclosure}>{selectedModelProvider?.label} · {selectedModelProvider?.model}<br />{modelSettings?.fundingMode === 'byok' ? 'Agency API key' : 'Office managed allowance'} · up to {officeModelMoney(modelSettings?.limits.maxCostMicros ?? 0)} per assignment{addAi ? '. Saved scan summaries and selected pin evidence will be sent to this provider.' : '.'}</p> : <p className={styles.modelDisclosure}>{modelLoading ? 'Checking model availability…' : modelError ? 'Model settings are unavailable. Verified scan review is ready.' : !modelSettings?.ready ? modelSettings?.note || 'Choose model funding and save an API key to enable interpretation.' : 'AI assignments will be available when the updated analyst worker connects.'}</p>}
                  <button type="button" className={styles.modelSettingsLink} disabled={!canAnalyze} onClick={() => { setModelSettingsOpen(true); void loadModelSettings(); }}>{modelSettings?.ready ? 'View model settings' : 'Set up model access'} <ArrowUpRight size={10} /></button>
                </div>
                <p className={styles.cost}><ShieldCheck size={15} /><span>Reads saved evidence. <strong>0 phone sessions.</strong> {addAi ? 'Model usage is tracked and funded separately.' : '0 model tokens with AI interpretation off.'}</span></p>
                {actionError && <div className={`${styles.notice} ${styles.error}`} role="alert" style={{ margin: 0 }}><TriangleAlert size={14} /><span>{actionError}</span></div>}
                <button type="submit" className={`${styles.button} ${styles.primary}`} disabled={!canAnalyze || !actualScanId || submitting || (addAi && !canUseAi)}>{submitting ? <Loader2 size={14} className={styles.spin} /> : !canAnalyze ? <LockKeyhole size={13} /> : <ArrowRight size={14} />}{submitting ? 'Saving assignment…' : !canAnalyze ? 'Beta access required' : addAi ? 'Assign with AI interpretation' : 'Assign to Visibility Analyst'}</button>
                <p className={styles.helper}>A verified brief with saved counts, coverage notes, and pin evidence. All work stays in your Stakeout account.</p>
              </form> : <>
                <label className={`${styles.field} ${styles.specialistClient}`}><span className={styles.fieldLabel}>Client view</span><select className={styles.select} value={selectedClient} onChange={event => changeClient(event.target.value)} aria-label="Assignment client"><option value="">All clients</option>{selectedClient && !clients.some(client => client.key === selectedClient) && <option value={selectedClient}>Selected client</option>}{clients.map(client => <option key={client.key} value={client.key}>{client.name}</option>)}</select></label>
                <OfficeSpecialistWorkspace key={`${assignmentRole}:${selectedClient}`} specialist={assignmentRole} scans={scans} listings={listings} sources={specialistSources} loading={sourcesLoading} error={sourcesError} actionError={actionError} canAnalyze={canAnalyze} workerReady={!['offline', 'loading', 'locked'].includes(deskPresentations[assignmentRole].analystState)} submitting={submitting} onRefresh={() => void loadSpecialistSources(true)} onAssign={assignSpecialist} />
              </>}
            </section>
            {assignmentRole === 'visibility' && <OfficeAutomationPanel scan={selectedScan} canAnalyze={canAnalyze} workerReady={Boolean(workerOnline && inventory?.worker.supportsAutomation)} />}
            <section ref={needsYouRef} tabIndex={-1} className={`${styles.panel} ${styles.workPanel}`} aria-labelledby="office-needs-title"><div className={styles.panelHeader}><h2 id="office-needs-title" className={styles.panelTitle}><CircleHelp size={14} /> Needs you</h2><span className={styles.count}>{attentionOrders.length}</span></div><div className={styles.sideBody}>{attentionOrders.length ? <div className={styles.needsList}>{attentionOrders.slice(0, 5).map((order) => <button type="button" className={styles.needsButton} key={order.id} onClick={() => openSavedWork(order.id)}><TriangleAlert size={14} /><span><strong>{order.targetBusiness}</strong><small>{order.modelReason || order.errorMessage || 'An assignment needs attention. Open its execution details.'}</small></span></button>)}</div> : <div className={styles.quiet}><CheckCheck size={18} /><div><p className={styles.quietTitle}>Nothing waiting on you.</p><p className={styles.quietCopy}>Blocked assignments appear here. Coverage gaps stay attached to each brief.</p></div></div>}</div></section>
            <p className={styles.sideNote}><strong>One Stakeout account.</strong> Your specialists use authorized scans, listings and Google properties. Saved briefs stay private; publication and sharing remain explicit actions.</p>
          </aside>
        </div>
      </div>
      {evidence && detail && <EvidenceDrawer evidence={evidence} orderId={detail.id} baseline={evidence.scanId !== detail.scanId} onClose={() => setEvidence(null)} />}
      {modelSettingsOpen && <OfficeModelSettings settings={modelSettings} canManage={modelCanManage} canSave={canAnalyze} loading={modelLoading} error={modelError} onRetry={() => void loadModelSettings()} onClose={() => setModelSettingsOpen(false)} onSaved={(settings) => { setModelSettings(settings); setModelError(''); requestKey.current = null; void loadInventory(); }} />}
    </div>
  );
}

function Brief({ report, snapshotHash, onEvidence }: { report: OfficeAnalysisReport; snapshotHash: string; onEvidence: (evidence: OfficeEvidence) => void }) {
  return <>
    <p className={styles.summary}>{report.summary}</p>
    <div className={styles.metrics}>{report.metrics.map((metric) => <div className={styles.metric} key={metric.key}><span className={styles.metricLabel}>{metric.label}</span><div className={styles.metricValue}>{metric.denominator ? <>{metric.numerator}<span className={styles.metricDenom}> / {metric.denominator}</span></> : <span style={{ fontSize: 13 }}>Not available</span>}</div><p className={styles.metricNote}>{metric.denominator && metric.percent !== null ? `${metric.percent}% · ` : ''}{metric.note}{metric.excluded ? ` · ${metric.excluded} excluded` : ''}</p></div>)}</div>
    <div className={styles.sectionLabel}><FileCheck2 size={13} /> Findings backed by saved evidence</div>
    {report.findings.map((finding) => {
      const evidence = report.evidence.filter((pin) => finding.evidenceIds.includes(pin.id));
      return <article className={styles.finding} key={finding.id}><h4 className={styles.findingTitle} data-severity={finding.severity}>{finding.severity === 'attention' ? <TriangleAlert size={13} /> : finding.severity === 'opportunity' ? <Search size={13} /> : <Check size={13} />}{finding.title}</h4><p>{finding.statement}</p>{finding.recommendedAction && <div className={styles.recommendation}><strong>Next step:</strong> {finding.recommendedAction}</div>}{evidence.length > 0 && <FindingEvidence key={finding.id} evidence={evidence} scanId={report.scanId} onEvidence={onEvidence} />}</article>;
    })}
    {report.evidence.length > 0 && <details className={styles.limitations}><summary>All saved pin observations · {report.evidence.length}</summary><div className={styles.evidencePills}>{report.evidence.map((pin) => <button type="button" key={pin.id} className={styles.evidencePill} onClick={() => onEvidence(pin)}><MapPin size={10} /><span>{pin.scanId !== report.scanId ? 'Baseline · ' : ''}{pin.label}{pin.status !== 'COMPLETED' ? ` · ${pin.status.toLowerCase()}` : ''}</span></button>)}</div></details>}
    {report.limitations.length > 0 && <details className={styles.limitations}><summary>Coverage and limitations · {report.limitations.length}</summary><ul>{report.limitations.map((limitation, index) => <li key={index}>{limitation}</li>)}</ul></details>}
    <div className={styles.proofFooter}><span title={snapshotHash}><Fingerprint size={11} style={{ display: 'inline', marginRight: 4, verticalAlign: 'text-bottom' }} /> Saved evidence snapshot · {snapshotHash.slice(0, 10)}</span><Link href={`/scans/${encodeURIComponent(report.scanId)}`} target="_blank">Current scan report <ExternalLink size={10} /></Link></div>
  </>;
}

function ModelInterpretation({ order, onEvidence, onSettings }: { order: OfficeWorkOrderDetail; onEvidence: (evidence: OfficeEvidence) => void; onSettings: () => void }) {
  const enrichment = order.enrichment;
  const interpretation = enrichment?.interpretation;
  const status = order.modelStatus;
  const pending = status === 'pending' || status === 'running';
  const unavailable = status === 'blocked' || status === 'failed' || status === 'unknown';
  const validation = enrichment?.status === 'failed' ? sanitizeOfficeModelValidation(enrichment.validation) : undefined;
  const outputNeedsReview = status === 'failed' && Boolean(validation?.issues.length);
  const label = outputNeedsReview ? 'Output needs review' : status === 'succeeded' ? 'Interpretation ready' : status === 'running' ? 'Reviewing evidence' : status === 'pending' ? 'Queued' : status === 'unknown' ? 'Outcome unresolved' : status === 'cancelled' ? 'Cancelled' : status === 'blocked' ? 'Needs connection or budget' : 'Interpretation unavailable';
  // Durable order totals include every request and any late settlements after a timeout/cancel.
  const tokens = order.modelTokens;
  const cost = order.modelCostMicros;
  const reserved = order.modelReservedMicros;
  return <section className={styles.modelReport} aria-label="Optional AI interpretation">
    <div className={styles.modelReportHeader}><div><h4><Sparkles size={14} /> AI interpretation</h4><p>{enrichment ? `${enrichment.provider === 'google' ? 'Google Cloud' : enrichment.provider === 'anthropic' ? 'Anthropic' : 'OpenAI'} · ${enrichment.model} · ${enrichment.fundingMode === 'byok' ? 'Agency API key' : 'Office managed'}` : 'Optional review of selected saved receipts'}</p></div><span className={styles.status} data-tone={status === 'succeeded' ? 'good' : pending ? 'active' : 'warning'}>{label}</span></div>
    {status === 'succeeded' && interpretation && order.report ? <>
      <p className={styles.modelSummary}>{interpretation.summary}</p>
      {interpretation.findings.map((finding, index) => {
        const supporting = order.report!.evidence.filter((pin) => finding.evidencePinIds.includes(pin.pinId));
        return <article className={styles.modelFinding} key={`${index}-${finding.title}`}><span className={styles.modelKind}>Hypothesis</span><h5>{finding.title}</h5><p>{finding.interpretation}</p>{finding.recommendedAction && <div className={styles.modelAction}><strong>Proposed next step:</strong> {finding.recommendedAction}</div>}{supporting.length > 0 && <FindingEvidence evidence={supporting} scanId={order.report!.scanId} onEvidence={onEvidence} />}</article>;
      })}
      {interpretation.limitations.length > 0 && <ul className={styles.modelLimits}>{interpretation.limitations.map((limitation, index) => <li key={index}>{limitation}</li>)}</ul>}
      <p className={styles.helper} style={{ marginTop: 12 }}>The verified measurements above remain the source for every count. Proposed actions require a separate decision.</p>
    </> : <p className={styles.modelSummary}>{order.modelReason || enrichment?.reason || (pending ? 'The bounded model step will interpret selected receipts and attach its evidence references here.' : status === 'cancelled' ? 'AI interpretation was cancelled.' : status === 'succeeded' ? 'The interpretation is saved. Its linked brief is being finalized.' : 'The AI interpretation is unavailable for this assignment.')}{unavailable && order.report ? ' Your verified scan brief and its receipts remain available above.' : ''}</p>}
    {outputNeedsReview && <ul className={styles.modelLimits} aria-label="Output validation issues">{validation!.issues.map((issue) => <li key={`${issue.code}:${issue.path}`}><strong>{validationField(issue.path)}</strong> · {OFFICE_MODEL_VALIDATION_LABELS[issue.code]}</li>)}</ul>}
    {unavailable && !outputNeedsReview && <button type="button" className={styles.modelSettingsLink} onClick={onSettings}>Review model settings <ArrowUpRight size={11} /></button>}
    <div className={styles.modelUsage}><span><strong>{Number.isFinite(tokens) ? tokens.toLocaleString() : 'Unavailable'}</strong> recorded model tokens</span><span><strong>{officeModelMoney(cost)}</strong> estimated provider cost</span><span><strong>0</strong> phone sessions</span></div>
    {reserved > 0 && <p className={styles.modelReservation}>{officeModelMoney(reserved)} reserved{status === 'unknown' ? ' while the provider outcome is unresolved' : ' for pending provider usage'}. Reserved usage has not been released as free capacity.</p>}
  </section>;
}

function FindingEvidence({ evidence, scanId, onEvidence }: { evidence: OfficeEvidence[]; scanId: string; onEvidence: (evidence: OfficeEvidence) => void }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? evidence : evidence.slice(0, 4);
  return <div className={styles.evidencePills}>{shown.map((pin) => <button type="button" key={pin.id} className={styles.evidencePill} onClick={() => onEvidence(pin)}><MapPin size={10} /><span>{pin.scanId !== scanId ? 'Baseline · ' : ''}{pin.label}{pin.city ? ` · ${pin.city}` : ''}</span><ArrowUpRight size={10} /></button>)}{evidence.length > 4 && <button type="button" className={styles.evidencePill} aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>{expanded ? 'Show fewer' : `+${evidence.length - 4} supporting pins`}</button>}</div>;
}

function EvidenceDrawer({ evidence, orderId, baseline, onClose }: { evidence: OfficeEvidence; orderId: string; baseline: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const [recording, setRecording] = useState<{ url: string | null; note: string; loading: boolean }>({ url: null, note: '', loading: true });
  const [videoFailed, setVideoFailed] = useState(false);
  const closeRef = useRef(onClose); closeRef.current = onClose;

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current(); }
      if (event.key !== 'Tab') return;
      const focusable = dialog.current?.querySelectorAll<HTMLElement>('a[href],button:not([disabled]),video[controls],[tabindex="0"]');
      if (!focusable?.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => { document.body.style.overflow = overflow; document.removeEventListener('keydown', key); opener?.focus(); };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setRecording({ url: null, note: '', loading: true }); setVideoFailed(false);
    void fetch(`/api/office/${encodeURIComponent(orderId)}/evidence/${encodeURIComponent(evidence.pinId)}`, { cache: 'no-store', signal: controller.signal })
      .then(readJson<EvidenceResponse>)
      .then((response) => {
        if (controller.signal.aborted) return;
        // The server only returns a recording when it can bind it to this saved observation.
        const url = typeof response.recordingUrl === 'string' && (/^\/(?!\/)/.test(response.recordingUrl) || response.recordingUrl.startsWith('https://')) ? response.recordingUrl : null;
        setRecording({ url, note: response.recordingNote || (evidence.hasRecording ? 'The original recording is not available in this saved snapshot. You can open the current source report below.' : 'No recording was available for this point when the brief was saved.'), loading: false });
      })
      .catch((error) => { if (!controller.signal.aborted) setRecording({ url: null, note: error instanceof Error ? error.message : 'Recording access could not be checked.', loading: false }); });
    return () => controller.abort();
  }, [orderId, evidence.pinId, evidence.hasRecording]);

  const rank = evidence.localRankState === 'observed' ? `#${evidence.rank}` : evidence.localRankState === 'not_found' ? 'Target not found' : evidence.localRankState === 'no_local_results' ? 'No local results' : 'Not established';
  return <>
    <div className={styles.overlay} onClick={onClose} aria-hidden="true" />
    <section ref={dialog} className={styles.drawer} role="dialog" aria-modal="true" aria-labelledby="office-evidence-title">
      <header className={styles.drawerHeader}><div><span className={styles.eyebrow}><Fingerprint size={12} /> {baseline ? 'Baseline pin evidence' : 'Saved pin evidence'}</span><h2 id="office-evidence-title">{evidence.label}{evidence.city ? ` · ${evidence.city}` : ''}</h2><p>{evidence.capturedAt ? `Captured ${when(evidence.capturedAt)}` : 'Capture time unavailable'} · {evidence.lat.toFixed(5)}, {evidence.lng.toFixed(5)}</p></div><button type="button" ref={closeButton} className={styles.iconButton} onClick={onClose} aria-label="Close evidence"><X size={17} /></button></header>
      <div className={styles.drawerBody}>
        <div className={styles.frozen}><ShieldCheck size={14} /><span>These observations were saved with this assignment. A later scan update does not rewrite this brief.</span></div>
        <div className={styles.factGrid}>
          <Fact label="Local position" value={rank} />
          <Fact label="AI Overview appeared" value={known(evidence.aiOverview)} />
          <Fact label="Business named" value={known(evidence.named)} />
          <Fact label="Business featured" value={known(evidence.featured)} />
          <Fact label="Google listing cited" value={known(evidence.listingCited)} />
          <Fact label="Website cited" value={known(evidence.websiteCited)} />
        </div>
        {evidence.possibleWebsiteCitation && <p className={styles.helper} style={{ marginTop: 10 }}>A possible website citation was captured but has not been verified.</p>}
        <h3 className={styles.sectionLabel}><Monitor size={13} /> Device recording</h3>
        {recording.loading ? <p className={styles.helper}>Checking the saved recording…</p> : recording.url && !videoFailed ? <video key={recording.url} className={styles.video} controls preload="metadata" src={recording.url} onError={() => setVideoFailed(true)} aria-label={`Device recording for ${evidence.label}`} /> : <p className={styles.helper}>{videoFailed ? 'The recording could not be loaded. The saved observations above are still available.' : recording.note}</p>}
        <h3 className={styles.sectionLabel}><FileText size={13} /> Captured AI text</h3>
        {evidence.aiExcerpt ? <div className={styles.excerpt}>{evidence.aiExcerpt}</div> : <p className={styles.helper}>{evidence.aiOverview === false ? 'An AI Overview was not observed at this point.' : 'No readable AI text was saved for this point.'}</p>}
        {evidence.citedSites.length > 0 && <><h3 className={styles.sectionLabel}>Captured cited sources</h3><div className={styles.sourceList}>{evidence.citedSites.map((source, index) => <span className={styles.source} key={`${index}-${source}`}>{source}</span>)}</div></>}
        {evidence.topResults.length > 0 && <><h3 className={styles.sectionLabel}>Captured local results</h3><ol className={styles.resultList}>{evidence.topResults.map((result, index) => <li key={`${index}-${result}`}>{result}</li>)}</ol></>}
        <div className={styles.drawerLinks}><Link className={styles.button} href={evidence.reportUrl} target="_blank">Current scan report <ExternalLink size={12} /></Link><button type="button" className={styles.button} onClick={onClose}>Back to the brief <ArrowRight size={12} /></button></div>
        <p className={styles.helper} style={{ marginTop: 10 }}>The current scan report may contain newer results if this scan was rerun.</p>
        <p className={styles.fingerprint}>Evidence ID: {evidence.id}{evidence.fingerprint ? <><br />Capture fingerprint: {evidence.fingerprint}</> : null}</p>
      </div>
    </section>
  </>;
}

function Fact({ label, value }: { label: string; value: string }) {
  return <div className={styles.fact}><span>{label}</span><strong>{value}</strong></div>;
}
