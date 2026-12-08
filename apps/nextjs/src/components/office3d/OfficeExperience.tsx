'use client';

import dynamic from 'next/dynamic';
import { Component, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { ArrowDown, ArrowRight, Building2, ChevronDown, Clock3, FileText, List, MapPin, Minus, Moon, Plus, RotateCcw, Search, ShieldCheck, Sun, TriangleAlert, X } from 'lucide-react';
import '@fontsource/instrument-serif/latin-400.css';
import '@fontsource/instrument-serif/latin-400-italic.css';
import type { OfficeDeskId, OfficePresentation, OfficeRenderState, OfficeScene3DProps, OfficeSceneTheme } from './types';
import styles from './OfficeExperience.module.css';

const OfficeScene3D = dynamic<OfficeScene3DProps>(() => import('./OfficeScene3D'), {
  ssr: false,
  loading: () => null,
});

const ROLES = [
  { id: 'visibility' as const, name: 'Visibility Analyst', number: '01', icon: Search, copy: 'Your search evidence, understood.' },
  { id: 'gbp' as const, name: 'GBP Specialist', number: '02', icon: MapPin, copy: 'Listing care, with your approval.' },
  { id: 'reporting' as const, name: 'Reporting Specialist', number: '03', icon: FileText, copy: 'Client updates, with proof attached.' },
];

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

export default function OfficeExperience({ presentation, deskPresentations, clients, selectedClient, canAssign, onClientChange, onAssign, onOpenWork, onOpenNeedsYou, onRoleOpen }: OfficeExperienceProps) {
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
  const reducedMotion = useReducedMotion();

  // The team dock follows the panel in DOM order. Move focus into the selected
  // desk so keyboard users reach its actions without traversing backwards.
  // This is a non-modal detail panel, so the rest of the office stays reachable.
  useEffect(() => {
    if (selectedDesk) deskHeading.current?.focus({ preventScroll: true });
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
    selectedTrigger.current = trigger ?? roleTriggers.current[desk] ?? null;
    setSelectedDesk(desk);
    onRoleOpen(desk);
    if (desk === selectedDesk) deskHeading.current?.focus({ preventScroll: true });
  }, [selectedDesk, onRoleOpen]);
  const closeDesk = () => {
    const trigger = selectedTrigger.current?.isConnected
      ? selectedTrigger.current
      : selectedDesk ? roleTriggers.current[selectedDesk] : null;
    setSelectedDesk(null);
    trigger?.focus({ preventScroll: true });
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

  return <section className={styles.experience} data-theme={theme} aria-labelledby="office-experience-title" onKeyDown={(event) => { if (event.key === 'Escape' && selectedDesk) { event.stopPropagation(); closeDesk(); } }}>
    <span className={styles.srOnly} role="status" aria-live="polite">{selectedRole && selectedPresentation ? `${selectedRole.name}. ${selectedPresentation.analystLabel}. Desk details are open.` : ''}</span>
    <div className={styles.topline}>
      <div className={styles.signature}><span className={styles.signatureMark} aria-hidden="true">S</span><span>STAKEOUT SEARCH<span className={styles.signatureDivider}>/</span>OFFICE</span><span className={styles.beta}>BETA</span></div>
      <div className={styles.viewControls}>
        <div className={styles.segmented} role="group" aria-label="Office view">
          <button type="button" aria-label="3D office" aria-pressed={view === 'scene'} onClick={() => updateView('scene')} title="3D office"><Building2 size={13} /><span>Office</span></button>
          <button type="button" aria-label="Team list" aria-pressed={view === 'list'} onClick={() => updateView('list')} title="Accessible team list"><List size={13} /><span>List</span></button>
        </div>
        <div className={styles.themeControls} role="group" aria-label="Office lighting">
          <button type="button" aria-label="Daylight theme" aria-pressed={theme === 'day'} onClick={() => updateTheme('day')}><Sun size={15} /></button>
          <button type="button" aria-label="Night theme" aria-pressed={theme === 'night'} onClick={() => updateTheme('night')}><Moon size={14} /></button>
        </div>
      </div>
    </div>

    <div className={styles.body}>
      <div className={styles.editorial}>
        <p className={styles.kicker}><span /> YOUR CLIENT INTELLIGENCE TEAM</p>
        <h1 id="office-experience-title" className={styles.title}>Stakeout<br /><em>Office.</em></h1>
        <p className={styles.introduction}>Your evidence.<br />Put to work.</p>

        <div className={styles.counts} aria-label={`Recent assignments for ${currentScope}`}>
          <div className={styles.metric}><strong>{count(presentation.activeCount)}</strong><div><span>ACTIVE<br />ASSIGNMENTS</span><small>{activityNote}</small></div></div>
          <div className={styles.metric}><strong>{count(presentation.readyCount)}</strong><div><span>SAVED<br />BRIEFS</span><small>Ready to inspect</small></div></div>
        </div>
        <p className={styles.countsNote}>Recent work in this client view.</p>

        <div className={styles.editorialActions}>
          <button type="button" className={styles.primaryAction} onClick={() => canAssign ? onAssign(selectedDesk ?? undefined) : onOpenWork()}>{canAssign ? 'Give an assignment' : 'Explore your workspace'}<ArrowRight size={15} /></button>
          <button type="button" className={styles.textAction} onClick={() => onOpenWork()}>View saved work <ArrowDown size={12} /></button>
        </div>
      </div>

      <div className={`${styles.stage} ${!showScene ? styles.stageList : ''}`}>
        <div className={styles.stageHeader}>
          <label className={styles.clientScope}><span className={styles.srOnly}>Office client</span><Building2 size={12} /><select value={selectedClient} onChange={(event) => onClientChange(event.target.value)} aria-label="Office client"><option value="">All clients</option>{selectedClient && !clients.some((client) => client.key === selectedClient) && <option value={selectedClient}>Selected client</option>}{clients.map((client) => <option key={client.key} value={client.key}>{client.name}</option>)}</select><ChevronDown size={11} /></label>
          {showScene && <div className={styles.cameraControls} role="group" aria-label="Office camera">
            <button type="button" aria-label="Zoom out office" title="Zoom out" onClick={() => setZoomStep((value) => value - 1)}><Minus size={14} /></button>
            <button type="button" aria-label="Zoom in office" title="Zoom in" onClick={() => setZoomStep((value) => value + 1)}><Plus size={14} /></button>
            <button type="button" className={styles.reset} onClick={resetView} aria-label="Reset office camera" title="Reset view"><RotateCcw size={13} /><span>Reset view</span></button>
          </div>}
        </div>

        {showScene ? <>
          <OfficeSceneBoundary key={sceneVersion} onUnavailable={onSceneUnavailable}>
            <OfficeScene3D theme={theme} selectedDesk={selectedDesk} analystState={deskPresentations.visibility.analystState} deskStates={{ visibility: deskPresentations.visibility.analystState, gbp: deskPresentations.gbp.analystState, reporting: deskPresentations.reporting.analystState }} onSelectDesk={selectDesk} onRenderStateChange={onRenderStateChange} resetViewKey={resetViewKey} zoomStep={zoomStep} reducedMotion={reducedMotion} className={styles.canvas} />
          </OfficeSceneBoundary>
          {renderState === 'loading' && <div className={styles.sceneLoading} role="status"><span className={styles.loadingFrame} aria-hidden="true"><Building2 size={30} /></span><span>Opening your office</span><small>Your assignments are available below.</small></div>}
          {renderState === 'ready' && !selectedDesk && <p className={styles.sceneHint}>Select a desk to explore your team.</p>}
        </> : <div className={styles.teamList}>
          {renderState === 'unavailable' && view === 'scene' && <div className={styles.renderNotice}><span>The office view is unavailable on this device. Your team and saved work are ready below.</span><button type="button" onClick={retryScene}>Try 3D again</button></div>}
          {ROLES.map(({ id, name, number, icon: Icon, copy }) => <button type="button" key={id} className={styles.teamCard} data-selected={selectedDesk === id} aria-pressed={selectedDesk === id} aria-controls={selectedDesk ? 'office-desk-panel' : undefined} onClick={(event) => selectDesk(id, event.currentTarget)}><span className={styles.teamCardTop}><Icon size={23} /><span>{number}</span></span><span className={styles.teamCardTitle}>{name}</span><span className={styles.teamCardCopy}>{copy}</span><span className={styles.roleState} data-state={tone(deskPresentations[id])}>{deskPresentations[id].analystLabel}<ArrowRight size={12} /></span></button>)}
        </div>}

        {selectedRole && selectedPresentation && <aside id="office-desk-panel" className={styles.deskPanel} aria-labelledby="office-desk-title">
          <div className={styles.deskPanelEyebrow}><span className={styles.panelDot} data-state={tone(selectedPresentation)} />{selectedPresentation.analystLabel}</div>
          <h2 id="office-desk-title" ref={deskHeading} tabIndex={-1}>{selectedRole.name}</h2>
          <button type="button" className={styles.closePanel} aria-label="Close desk details" onClick={closeDesk}><X size={14} /></button>
          <p>{selectedPresentation.analystDescription}</p>
          {selectedPresentation.currentClient && <div className={styles.currentWork}><span>{['working', 'queued'].includes(selectedPresentation.analystState) ? 'Current assignment' : 'Saved assignment'}</span><strong>{selectedPresentation.currentClient}</strong>{selectedPresentation.currentStepLabel && <small>{selectedPresentation.currentStepLabel}</small>}</div>}
          {selectedPresentation.countsAvailable && <span className={styles.futureNote}>{selectedPresentation.workingCount} working · {selectedPresentation.queuedCount} queued · {selectedPresentation.readyCount} ready</span>}
          <button type="button" className={styles.panelAction} onClick={() => currentOrderId ? onOpenWork(currentOrderId, selectedRole.id) : canAssign ? onAssign(selectedRole.id) : onOpenWork(undefined, selectedRole.id)}>{currentOrderId ? 'Open assignment' : canAssign ? 'Give an assignment' : 'View saved work'}<ArrowRight size={13} /></button>
          {currentOrderId && canAssign && <button type="button" className={styles.panelAction} onClick={() => onAssign(selectedRole.id)}>New assignment<ArrowRight size={13} /></button>}
        </aside>}
      </div>
    </div>

    <div className={styles.teamDock}>
      <div className={styles.dockLabel}><span>THE TEAM</span><small>Choose a desk</small></div>
      <div className={styles.roleButtons} role="group" aria-label="Office team">
        {ROLES.map(({ id, name, number, icon: Icon }) => <button type="button" key={id} ref={(element) => { roleTriggers.current[id] = element; }} className={styles.roleButton} data-selected={selectedDesk === id} aria-pressed={selectedDesk === id} aria-controls={selectedDesk ? 'office-desk-panel' : undefined} onClick={(event) => selectDesk(id, event.currentTarget)}><span className={styles.roleNumber}>{number}</span><Icon size={16} /><span className={styles.roleName}>{name}<small><i data-state={tone(deskPresentations[id])} />{deskPresentations[id].analystLabel}</small></span><ArrowRight className={styles.roleArrow} size={13} /></button>)}
      </div>
    </div>

    <footer className={styles.footer}>
      <span className={styles.connection} title={heartbeat ? `Last worker connection ${heartbeat}` : 'No worker connection time is available'}><Clock3 size={11} />{presentation.workerLabel}{heartbeatTime && <span className={styles.heartbeat}>Last seen {heartbeatTime}</span>}</span>
      <span className={styles.evidenceNote}><ShieldCheck size={12} /> Saved evidence · 0 phone sessions</span>
      {presentation.countsAvailable && presentation.attentionCount > 0 ? <button type="button" onClick={onOpenNeedsYou} className={styles.attention}><TriangleAlert size={12} />{presentation.attentionCount} {presentation.attentionCount === 1 ? 'assignment needs' : 'assignments need'} attention <ArrowRight size={11} /></button> : <span className={styles.footerBrand}>WORK YOU CAN VERIFY.</span>}
    </footer>
  </section>;
}
