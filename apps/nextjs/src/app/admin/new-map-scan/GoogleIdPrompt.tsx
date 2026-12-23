'use client';
import { useState } from 'react';
import { Check } from 'lucide-react';
import { googleIdHelp } from './businessRules';
import { businessRequest } from './NewBusiness';
import type { Site } from './plan';
import s from './builder.module.css';

/** For a business saved before its Google ID was required: it is asked for here, and scanning waits for it. */
export function GoogleIdPrompt({
  workspaceKey,
  site,
  saved,
}: {
  workspaceKey: string;
  site: Site;
  saved: (site: Site) => void;
}) {
  const [text, type] = useState(''),
    [busy, wait] = useState(false),
    [error, report] = useState('');
  async function save() {
    if (busy || !text.trim()) return;
    wait(true);
    report('');
    try {
      const { business } = await businessRequest(workspaceKey, { action: 'identify', id: site.id, kgmid: text.trim() });
      if (!business?.kgmid) throw Error('The ID was not saved. Reload the page and try again.');
      saved(business);
    } catch (e) {
      report(e instanceof Error ? e.message : 'The ID was not saved. Try again.');
      wait(false);
    }
  }
  return (
    <form
      className={s.needId}
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <label htmlFor="google-id">Add this business’s Google ID to scan it</label>
      <p id="google-id-why">{googleIdHelp}</p>
      <div>
        <input
          id="google-id"
          type="text"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          maxLength={4000}
          aria-describedby="google-id-why"
          placeholder="Google Maps share link or /g/…"
          value={text}
          disabled={busy}
          onChange={(e) => type(e.target.value)}
        />
        <button type="submit" disabled={busy || !text.trim()}>
          <Check />
          {busy ? 'Saving…' : 'Save'}
        </button>
      </div>
      {error && (
        <p className={s.warning} role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
