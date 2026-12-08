'use client';

import dynamic from 'next/dynamic';
import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowRight, BarChart3, Building2, ChevronDown, FileText, List, MapPin, Minus, Moon, Plus, Radar, RotateCcw, Search, ShieldCheck, Sparkles, Sun, Target, TriangleAlert, X } from 'lucide-react';
import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import type { OfficeDeskId, OfficePresentation, OfficeRenderState, OfficeScene3DProps, OfficeSceneTheme } from './types';
import { OFFICE_ROSTER } from './officeRoster';
import styles from './OfficeExperience.module.css';

const OfficeScene3D = dynamic<OfficeScene3DProps>(() => import('./OfficeScene3D'), {
  ssr: false,
  loading: () => null,
});

const ROLE_ICONS = { visibility: Search, gbp: MapPin, reporting: FileText, 'data-science': BarChart3, conversion: Target, 'ai-visibility': Sparkles, 'maps-onebox': Radar };
const ROLES = OFFICE_ROSTER.map(role => ({ ...role, icon: ROLE_ICONS[role.id], copy: role.description }));

type OfficeExperienceProps = {
  presentation: OfficePresentation;
  deskPresentations: Record<OfficeDeskId, OfficePresentation>;
  clients: { key: string; name: string }[];
  selectedClient: string;
  canAssign: boolean;
  onClientChange: (value: string) => void;
  onAssign: (role?: OfficeDeskId) => void;
  onOpenWork: (orderId?: string, role?: OfficeDeskId) => void;
  onOpenNeedsYou: () => void;
  onRoleOpen: (role: OfficeDeskId) => void;
  assignmentRole: OfficeDeskId;
  assignmentPanel: ReactNode;
};

class OfficeSceneBoundary extends Component<{ children: ReactNode; onUnavailable: () => void }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onUnavailable(); }
  render() { return this.state.failed ? null : this.props.children; }
}

function useReducedMotion() {
  const [reduced, setReduced] = useState(true);
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(media.matches);
    update(); media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);
  return reduced;
}

function focusVisible(element: HTMLElement | null | undefined) {
  if (!element) return;
  element.focus({ preventScroll: true });
  const bounds = element.getBoundingClientRect();
  if (bounds.top < 0 || bounds.bottom > window.innerHeight || bounds.left < 0 || bounds.right > window.innerWidth) {
    element.scrollIntoView({ behavior: 'auto', block: 'nearest', inline: 'nearest' });
  }
}

export default function OfficeExperience({ presentation, deskPresentations, clients, selectedClient, canAssign, onClientChange, onAssign, onOpenWork, onOpenNeedsYou, onRoleOpen, assignmentRole, assignmentPanel }: OfficeExperienceProps) {
  const [theme, setTheme] = useState<OfficeSceneTheme>('day');
  const [view, setView] = useState<'scene' | 'list'>('scene');
  const [selectedDesk, setSelectedDesk] = useState<OfficeDeskId | null>(null);
  const [renderState, setRenderState] = useState<OfficeRenderState>('loading');
  const [resetViewKey, setResetViewKey] = useState(0);
  const [zoomStep, setZoomStep] = useState(0);
  const [sceneVersion, setSceneVersion] = useState(0);
  const roleTriggers = useRef<Partial<Record<OfficeDeskId, HTMLButtonElement | null>>>({});
  const selectedTrigger = useRef<HTMLButtonElement | null>(null);
  const deskHeading = useRef<HTMLHeadingElement | null>(null);
  const previousAssignmentRole = useRef(assignmentRole);
  const focusDeskDetails = useRef(true);
  const reducedMotion = useReducedMotion();

  // A form role change selects its desk without moving focus out of the form.
  // Comparing role revisions preserves the initial overview and explicit Reset.
  useEffect(() => {
    if (previousAssignmentRole.current === assignmentRole) return;
    previousAssignmentRole.current = assignmentRole;
    if (selectedDesk === assignmentRole) return;
    focusDeskDetails.current = false;
    selectedTrigger.current = document.activeElement instanceof HTMLButtonElement
      ? document.activeElement : roleTriggers.current[assignmentRole] ?? null;
    setSelectedDesk(assignmentRole);
  }, [assignmentRole, selectedDesk]);

  // Move focus into the selected desk details while keeping the room and
  // assignment form reachable in this non-modal workspace.
  // This is a non-modal detail panel, so the rest of the office stays reachable.
  useEffect(() => {
    if (selectedDesk && focusDeskDetails.current) focusVisible(deskHeading.current);
    focusDeskDetails.current = true;
  }, [selectedDesk]);

  useEffect(() => {
    try {
      const savedTheme = localStorage.getItem('stakeout-office-theme');
      const savedView = localStorage.getItem('stakeout-office-view');
      if (savedTheme === 'day' || savedTheme === 'night') setTheme(savedTheme);
      if (savedView === 'list') setView('list');
    } catch { /* The office also works with browser storage disabled. */ }
  }, []);

  const updateTheme = (next: OfficeSceneTheme) => {
    setTheme(next);
    try { localStorage.setItem('stakeout-office-theme', next); } catch { /* Optional preference. */ }
  };
  const updateView = (next: 'scene' | 'list') => {
    setView(next);
    try { localStorage.setItem('stakeout-office-view', next); } catch { /* Optional preference. */ }
  };
  const onSceneUnavailable = useCallback(() => setRenderState('unavailable'), []);
  const onRenderStateChange = useCallback((state: OfficeRenderState) => setRenderState(state), []);
  const selectDesk = useCallback((desk: OfficeDeskId, trigger?: HTMLButtonElement) => {
    focusDeskDetails.current = true;
    selectedTrigger.current = trigger ?? roleTriggers.current[desk] ?? null;
    setSelectedDesk(desk);
    onRoleOpen(desk);
    if (desk === selectedDesk) focusVisible(deskHeading.current);
  }, [selectedDesk, onRoleOpen]);
  const closeDesk = () => {
    const trigger = selectedTrigger.current?.isConnected
      ? selectedTrigger.current
      : selectedDesk ? roleTriggers.current[selectedDesk] : null;
    setSelectedDesk(null);
    focusVisible(trigger);
  };
  const resetView = () => { setSelectedDesk(null); setResetViewKey((value) => value + 1); };
  const retryScene = () => { setRenderState('loading'); setSceneVersion((value) => value + 1); updateView('scene'); };
  const showScene = view === 'scene' && renderState !== 'unavailable';
  const selectedRole = ROLES.find((role) => role.id === selectedDesk);
  const count = (value: number) => presentation.countsAvailable ? String(value) : '—';
  const currentScope = clients.find((client) => client.key === selectedClient)?.name ?? (selectedClient ? 'Selected client' : 'All clients');
  const tone = (view: OfficePresentation) => view.analystState === 'working' ? 'working' : ['needs_attention', 'offline'].includes(view.analystState) ? 'attention' : view.analystState === 'queued' ? 'queued' : 'quiet';
  const selectedPresentation = selectedRole ? deskPresentations[selectedRole.id] : null;
  const currentOrderId = selectedPresentation?.currentOrderId ?? undefined;
  const activityNote = !presentation.countsAvailable
    ? presentation.analystState === 'loading' ? 'Loading recent work' : 'Status unavailable'
    : presentation.analystState === 'offline' ? 'Connection unavailable'
    : `${presentation.workingCount} running · ${presentation.queuedCount} queued`;
  const heartbeat = presentation.heartbeatAt && Number.isFinite(new Date(presentation.heartbeatAt).getTime())
    ? new Date(presentation.heartbeatAt).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : null;
  const heartbeatTime = heartbeat && presentation.heartbeatAt ? new Date(presentation.heartbeatAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }) : null;

  const usesScanReceipts = ['visibility', 'ai-visibility', 'maps-onebox'].includes(assignmentRole);
  const workflowSource = usesScanReceipts ? 'Assign Completed Scan' : assignmentRole === 'gbp' ? 'Assign Connected Listing' : assignmentRole === 'conversion' ? 'Choose Website Evidence' : assignmentRole === 'data-science' ? 'Choose Analysis Sources' : 'Choose Reporting Sources';
  const workflowReview = usesScanReceipts ? 'Inspect Brief & Pin Receipts' : assignmentRole === 'gbp' ? 'Inspect Brief & Drafts' : 'Inspect Report & Sources';
  const focusTeam = () => {
    const trigger = roleTriggers.current[selectedDesk ?? assignmentRole];
    trigger?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'nearest' });
    trigger?.focus({ preventScroll: true });
  };

  return <section className={styles.experience} data-theme={theme} aria-labelledby="office-experience-title" onKeyDown={(event) => { if (event.key === 'Escape' && selectedDesk) { event.stopPropagation(); closeDesk(); } }}>
    <span className={styles.srOnly} role="status" aria-live="polite">{selectedRole && selectedPresentation ? `${selectedRole.name}. ${selectedPresentation.analystLabel}. Desk details are open.` : ''}</span>
    <div className={styles.topline}>
      <div className={styles.signature}><span className={styles.signatureMark} aria-hidden="true">S</span><div><h1 id="office-experience-title">Stakeout Office<span className={styles.beta}>BETA</span></h1><p>Your client intelligence team.</p></div></div>
      <div className={styles.viewControls}>
        <div className={styles.segmented} role="group" aria-label="Office view">
          <button type="button" aria-label="3D office" aria-pressed={view === 'scene'} onClick={() => updateView('scene')} title="3D office"><Building2 size={14} /><span>3D Office</span></button>
          <button type="button" aria-label="Team list" aria-pressed={view === 'list'} onClick={() => updateView('list')} title="Accessible team list"><List size={14} /><span>List</span></button>
        </div>
        <div className={styles.themeControls} role="group" aria-label="Office lighting">
          <button type="button" aria-label="Daylight theme" aria-pressed={theme === 'day'} onClick={() => updateTheme('day')}><Sun size={15} /></button>
          <button type="button" aria-label="Night theme" aria-pressed={theme === 'night'} onClick={() => updateTheme('night')}><Moon size={14} /></button>
        </div>
      </div>
    </div>

    <nav className={styles.workflow} aria-label="Office workflow">
      <ol>
        <li><button type="button" onClick={focusTeam}><span className={styles.stepNumber}>1</span><span><strong>Select Desk</strong><small>Choose your specialist</small></span></button><ArrowRight className={styles.stepArrow} size={14} aria-hidden="true" /></li>
        <li><button type="button" onClick={() => onAssign(assignmentRole)}><span className={styles.stepNumber}>2</span><span><strong>{workflowSource}</strong><small>{assignmentRole === 'visibility' ? 'Use the saved evidence you have' : 'Choose the exact client source'}</small></span></button><ArrowRight className={styles.stepArrow} size={14} aria-hidden="true" /></li>
        <li><button type="button" onClick={() => onOpenWork(undefined, assignmentRole)}><span className={styles.stepNumber}>3</span><span><strong>{workflowReview}</strong><small>Open the evidence behind the work</small></span></button></li>
      </ol>
    </nav>

    <div className={styles.activityBar} aria-label={`Recent assignments for ${currentScope}`}>
      <div className={styles.activityCounts}><span><strong>{count(presentation.activeCount)}</strong> active <small>{activityNote}</small></span><button type="button" onClick={() => onOpenWork()}><strong>{count(presentation.readyCount)}</strong> saved briefs <ArrowRight size={11} /></button>{presentation.countsAvailable && presentation.attentionCount > 0 && <button type="button" className={styles.attention} onClick={onOpenNeedsYou}><TriangleAlert size={12} /><strong>{count(presentation.attentionCount)}</strong> need attention</button>}</div>
      <span className={styles.connection} title={heartbeat ? `Last worker connection ${heartbeat}` : 'No worker connection time is available'}><span className={styles.connectionDot} data-state={presentation.analystState} />{presentation.workerLabel === 'Worker available' ? 'Team connected' : presentation.workerLabel === 'Checking worker status' ? 'Connecting your team' : 'Team connection unavailable'}{heartbeatTime && <span className={styles.srOnly}>Last seen {heartbeatTime}</span>}</span>
    </div>

    <div className={styles.body}>
      <div className={styles.sceneColumn}>
        <div className={`${styles.stage} ${!showScene ? styles.stageList : ''}`}>
          <div className={styles.stageHeader}>
            <label className={styles.clientScope}><span className={styles.srOnly}>Office client</span><Building2 size={13} /><select value={selectedClient} onChange={(event) => onClientChange(event.target.value)} aria-label="Office client"><option value="">All clients</option>{selectedClient && !clients.some((client) => client.key === selectedClient) && <option value={selectedClient}>Selected client</option>}{clients.map((client) => <option key={client.key} value={client.key}>{client.name}</option>)}</select><ChevronDown size={11} /></label>
            {showScene && <div className={styles.cameraControls} role="group" aria-label="Office camera">
              <button type="button" aria-label="Zoom out office" title="Zoom out" onClick={() => setZoomStep((value) => value - 1)}><Minus size={14} /></button>
              <button type="button" aria-label="Zoom in office" title="Zoom in" onClick={() => setZoomStep((value) => value + 1)}><Plus size={14} /></button>
              <button type="button" className={styles.reset} onClick={resetView} aria-label="Reset office camera" title="Reset view"><RotateCcw size={13} /><span>Reset</span></button>
            </div>}
          </div>
          {showScene ? <>
            <OfficeSceneBoundary key={sceneVersion} onUnavailable={onSceneUnavailable}>
              <OfficeScene3D theme={theme} selectedDesk={selectedDesk} analystState={deskPresentations.visibility.analystState} deskStates={Object.fromEntries(ROLES.map(role => [role.id, deskPresentations[role.id].analystState])) as Record<OfficeDeskId, OfficePresentation['analystState']>} deskPresentations={deskPresentations} onSelectDesk={selectDesk} onRenderStateChange={onRenderStateChange} resetViewKey={resetViewKey} zoomStep={zoomStep} reducedMotion={reducedMotion} className={styles.canvas} />
            </OfficeSceneBoundary>
            {renderState === 'loading' && <div className={styles.sceneLoading} role="status"><span className={styles.loadingFrame} aria-hidden="true"><Building2 size={30} /></span><span>Opening your office</span><small>Your assignment controls are ready beside the scene.</small></div>}
            {renderState === 'ready' && <p className={styles.sceneHint}>Select a desk · Drag to pan · Use + / − to zoom</p>}
          </> : <div className={styles.teamList}>
            {renderState === 'unavailable' && view === 'scene' && <div className={styles.renderNotice}><span>The office view is unavailable on this device. Your team and assignments remain available.</span><button type="button" onClick={retryScene}>Try 3D again</button></div>}
            {ROLES.map(({ id, name, number, icon: Icon, copy }) => <button type="button" key={id} className={styles.teamCard} data-selected={selectedDesk === id} aria-pressed={selectedDesk === id} aria-controls={selectedDesk === id ? 'office-desk-panel' : undefined} onClick={(event) => selectDesk(id, event.currentTarget)}><span className={styles.teamCardTop}><Icon size={22} /><span>{number}</span><span className={styles.liveBadge}>LIVE</span></span><span className={styles.teamCardTitle}>{name}</span><span className={styles.teamCardCopy}>{copy}</span><span className={styles.roleState} data-state={tone(deskPresentations[id])}>{deskPresentations[id].analystLabel}<ArrowRight size={12} /></span></button>)}
          </div>}
        </div>

        <div className={styles.teamDock}>
          <div className={styles.roleButtons} role="group" aria-label="Office team">
            {ROLES.map(({ id, name, number, icon: Icon }) => <button type="button" key={id} ref={(element) => { roleTriggers.current[id] = element; }} className={styles.roleButton} data-selected={selectedDesk === id} aria-pressed={selectedDesk === id} aria-controls={selectedDesk === id ? 'office-desk-panel' : undefined} onClick={(event) => selectDesk(id, event.currentTarget)}><span className={styles.roleNumber}>{number}</span><Icon size={16} /><span className={styles.roleName}><span>{name}<span className={styles.liveBadge}>LIVE</span></span><small><i data-state={tone(deskPresentations[id])} />{deskPresentations[id].analystLabel}</small></span></button>)}
          </div>
        </div>

        {selectedRole && selectedPresentation && <aside id="office-desk-panel" className={styles.deskPanel} aria-labelledby="office-desk-title">
          <div className={styles.deskSummary}><div className={styles.deskPanelEyebrow}><span className={styles.panelDot} data-state={tone(selectedPresentation)} />{selectedPresentation.analystLabel}</div><h2 id="office-desk-title" ref={deskHeading} tabIndex={-1}>{selectedRole.name}</h2><button type="button" className={styles.closePanel} aria-label="Close desk details" onClick={closeDesk}><X size={15} /></button><p>{selectedPresentation.analystDescription}</p>{selectedPresentation.currentClient && <div className={styles.currentWork}><strong>{selectedPresentation.currentClient}</strong>{selectedPresentation.currentStepLabel && <small>{selectedPresentation.currentStepLabel}</small>}</div>}</div>
          <div className={styles.deskActions}>{selectedPresentation.countsAvailable && <span className={styles.deskCounts}>{selectedPresentation.workingCount} working · {selectedPresentation.queuedCount} queued · {selectedPresentation.readyCount} ready</span>}<button type="button" className={styles.panelAction} onClick={() => currentOrderId ? onOpenWork(currentOrderId, selectedRole.id) : canAssign ? onAssign(selectedRole.id) : onOpenWork(undefined, selectedRole.id)}>{currentOrderId ? 'Open assignment' : canAssign ? 'Give an assignment' : 'View saved work'}<ArrowRight size={13} /></button>{currentOrderId && canAssign && <button type="button" className={styles.panelSecondary} onClick={() => onAssign(selectedRole.id)}>New assignment<ArrowRight size={12} /></button>}</div>
        </aside>}
      </div>
      <div className={styles.actionDock} data-office-assignment-dock="true">{assignmentPanel}</div>
    </div>

    <footer className={styles.footer}><span className={styles.evidenceNote}><ShieldCheck size={12} /> Saved evidence · 0 phone sessions</span><span>One account. Seven live specialists. Work you can verify.</span></footer>
  </section>;
}
