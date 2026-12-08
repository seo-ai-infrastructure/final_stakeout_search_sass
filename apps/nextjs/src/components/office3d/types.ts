import type { OfficeRole } from '@stakeout/core/officeSpecialistTypes';

/** Presentation-only state. The Office API remains the authority for work and actions. */
export type OfficeDeskId = OfficeRole;
export type OfficeSceneTheme = 'day' | 'night';
export type OfficeAnalystState = 'loading' | 'idle' | 'queued' | 'working' | 'needs_attention' | 'offline' | 'locked';
export type OfficeRenderState = 'loading' | 'ready' | 'unavailable';

export interface OfficeScene3DProps {
  theme: OfficeSceneTheme;
  selectedDesk: OfficeDeskId | null;
  analystState: OfficeAnalystState;
  deskStates?: Record<OfficeDeskId, OfficeAnalystState>;
  deskPresentations?: Record<OfficeDeskId, OfficePresentation>;
  onSelectDesk: (desk: OfficeDeskId, trigger?: HTMLButtonElement) => void;
  onRenderStateChange?: (state: OfficeRenderState) => void;
  resetViewKey?: number;
  /** Increment/decrement to request one bounded camera zoom step. */
  zoomStep?: number;
  reducedMotion?: boolean;
  className?: string;
}

export interface OfficePresentation {
  analystState: OfficeAnalystState;
  analystLabel: string;
  analystDescription: string;
  currentOrderId: string | null;
  currentStepLabel: string | null;
  currentClient: string | null;
  activeCount: number;
  queuedCount: number;
  workingCount: number;
  readyCount: number;
  attentionCount: number;
  loadedOrderCount: number;
  heartbeatAt: string | null;
  workerLabel: string;
  countsAvailable: boolean;
}
