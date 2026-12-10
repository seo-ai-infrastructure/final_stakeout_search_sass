'use client';

import { useRef, useState } from 'react';
import ui from './ConversationWorkspace.module.css';

type Props = {
  scanId: string;
  pinId: string;
  turn: number;
  target: string;
  evidenceKey: string;
  verified: boolean;
  onRefresh: (scanId: string, pinId: string, turn: number, conflict?: boolean) => void;
};

export default function ConversationAbsenceReview({scanId, pinId, turn, target, evidenceKey, verified, onRefresh}: Props) {
  const [affirmed, setAffirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const inFlight = useRef(false);

  async function save() {
    if (inFlight.current || (!verified && !affirmed)) return;
    inFlight.current = true;
    setSaving(true);
    setError('');
    try {
      const response = await fetch(`/api/admin/conversations/${encodeURIComponent(scanId)}/absence-review`, {
        method: 'POST', cache: 'no-store', headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({pinId, turn, action: verified ? 'clear' : 'confirm', evidenceKey}),
      });
      if (response.status === 409) {
        onRefresh(scanId, pinId, turn, true);
        return;
      }
      const result = await response.json();
      if (!response.ok || result.ok !== true) throw new Error(result.error || 'The review could not be saved.');
      onRefresh(scanId, pinId, turn);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The review could not be saved.');
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  }

  return <div className={ui.absenceReview}>
    {verified ? <div className={ui.reviewed}>
      <span>Verified from the recording</span>
      <button type="button" disabled={saving} onClick={save}>{saving ? 'Updating…' : 'Undo review'}</button>
    </div> : <details>
      <summary>Review this turn</summary>
      <label><input type="checkbox" disabled={saving} checked={affirmed} onChange={event=>setAffirmed(event.target.checked)}/>
        <span>I watched the full reply for Turn {turn}, including its business cards. It did not name {target}.</span>
      </label>
      <button type="button" disabled={!affirmed || saving} onClick={save}>{saving ? 'Saving…' : 'Mark not mentioned'}</button>
    </details>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
