'use client';

import type { MutableRefObject } from 'react';
import { OFFICE_DESK_LABELS, officeDeskLabelStatus } from './officeProjectedLabels';
import type { OfficeDeskId, OfficeScene3DProps } from './types';
import styles from './OfficeDeskLabels.module.css';

export type OfficeDeskLabelRefs = MutableRefObject<Record<OfficeDeskId, HTMLButtonElement | null>>;
export type OfficeDeskLeaderRefs = MutableRefObject<Record<OfficeDeskId, SVGLineElement | null>>;

/** Local React Html adapter for the existing Three renderer. OfficeScene3D projects
 * its DOM ref from the desk's world anchor; text and native button behavior stay in React.
 */
function Html({ desk, scene, labelRefs }: { desk: typeof OFFICE_DESK_LABELS[number]; scene: OfficeScene3DProps; labelRefs: OfficeDeskLabelRefs }) {
  const status = officeDeskLabelStatus(scene.deskPresentations?.[desk.id], scene.deskStates?.[desk.id] ?? (desk.id === 'visibility' ? scene.analystState : undefined));
  return <button ref={node => { labelRefs.current[desk.id] = node; }} type="button" className={styles.label}
    data-office-label={desk.id} data-office-label-status={status.state} aria-pressed={scene.selectedDesk === desk.id}
    aria-label={`Desk ${desk.number}: ${desk.name}. Live workflow. ${status.label}${status.count ? '. ' + status.count : ''}. Open desk details.`}
    title={`${desk.name}. ${status.label}. ${status.detail}`} onClick={event => { event.stopPropagation(); scene.onSelectDesk(desk.id, event.currentTarget); }}>
    <span className={styles.eyebrow}><span>Desk {desk.number}</span><span className={styles.live} title="Implemented specialist; current availability is shown below">LIVE</span></span>
    <span className={styles.name}><span className={styles.fullName}>{desk.name}</span><span className={styles.shortName} aria-hidden="true">{desk.shortName}</span></span>
    <span className={styles.statusRow}><span className={styles.dot} aria-hidden="true" /><span className={styles.status}>{status.label}</span>{status.count && <span className={styles.count}>{status.count}</span>}</span>
  </button>;
}

/** React owns accessible text and actions; the scene projects these existing DOM nodes. */
export default function OfficeDeskLabels({ scene, layerRef, labelRefs, leaderRefs }: {
  scene: OfficeScene3DProps;
  layerRef: MutableRefObject<HTMLDivElement | null>;
  labelRefs: OfficeDeskLabelRefs;
  leaderRefs: OfficeDeskLeaderRefs;
}) {
  return <div ref={layerRef} className={styles.layer} data-theme={scene.theme} data-office-labels="projected" role="group" aria-label="Specialist desks">
    <svg className={styles.leaders} aria-hidden="true" focusable="false">{OFFICE_DESK_LABELS.map(desk => <line key={desk.id} ref={node => { leaderRefs.current[desk.id] = node; }} className={styles.leader} data-selected={scene.selectedDesk === desk.id} />)}</svg>
    {OFFICE_DESK_LABELS.map(desk => <Html key={desk.id} desk={desk} scene={scene} labelRefs={labelRefs} />)}
  </div>;
}
