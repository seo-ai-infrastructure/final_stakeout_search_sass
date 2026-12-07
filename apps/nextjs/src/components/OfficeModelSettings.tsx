'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, KeyRound, Loader2, LockKeyhole, ShieldCheck, Sparkles, TriangleAlert, X } from 'lucide-react';
import type { OfficeModelSettings as OfficeModelSettingsValue } from '@stakeout/core/officeModelTypes';
import styles from './OfficeModelSettings.module.css';

export type { OfficeModelSettings as OfficeModelSettingsValue } from '@stakeout/core/officeModelTypes';

/** Model money uses integer millionths of a US dollar, independently of phone sessions. */
export function officeModelMoney(micros: number): string {
  if (!Number.isFinite(micros) || micros < 0) return 'Unavailable';
  if (micros > 0 && micros < 100) return '<$0.0001';
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: micros > 0 && micros < 1_000_000 ? 4 : 2 }).format(micros / 1_000_000);
}

type Props = {
  settings: OfficeModelSettingsValue | null;
  canManage: boolean;
  canSave: boolean;
  loading: boolean;
  error: string;
  onSaved: (settings: OfficeModelSettingsValue) => void;
  onRetry: () => void;
  onClose: () => void;
};

export default function OfficeModelSettings({ settings, canManage, canSave, loading, error, onSaved, onRetry, onClose }: Props) {
  const [provider, setProvider] = useState<OfficeModelSettingsValue['provider']>(settings?.provider ?? 'openai');
  const [fundingMode, setFundingMode] = useState<OfficeModelSettingsValue['fundingMode']>(settings?.fundingMode ?? 'byok');
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState<'save' | 'revoke' | null>(null);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const close = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLElement>(null);
  const hydrated = useRef(Boolean(settings));
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const selectedProvider = settings?.providers.find((item) => item.id === provider);

  useEffect(() => {
    if (settings && !hydrated.current) { setProvider(settings.provider); setFundingMode(settings.fundingMode); hydrated.current = true; }
  }, [settings]);

  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden'; close.current?.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current(); }
      if (event.key !== 'Tab') return;
      const targets = dialog.current?.querySelectorAll<HTMLElement>('button:not([disabled]),input:not([disabled]),select:not([disabled]),a[href]');
      if (!targets?.length) return;
      const first = targets[0], last = targets[targets.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', key);
    return () => { document.body.style.overflow = overflow; document.removeEventListener('keydown', key); opener?.focus(); };
  }, []);

  async function submit(action: 'save' | 'revoke') {
    if (!canManage || busy || !settings || (action === 'save' && !canSave)) return;
    const suppliedKey = apiKey.trim();
    setApiKey(''); setBusy(action); setFormError(''); setNotice('');
    try {
      const response = await fetch('/api/office/model-settings', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'revoke' ? { action, provider } : { action, provider, fundingMode, ...(suppliedKey ? { apiKey: suppliedKey } : {}) }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.settings) throw new Error(typeof body.error === 'string' ? body.error : 'The model settings could not be saved.');
      const saved = body.settings as OfficeModelSettingsValue;
      setProvider(saved.provider); setFundingMode(saved.fundingMode);
      onSaved(saved);
      setNotice(action === 'revoke' ? 'Stored API key removed.' : 'Settings saved. Provider access is checked when an AI assignment runs.');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'The settings could not be saved.';
      setFormError(message + (suppliedKey ? ' Re-enter the API key to try saving it again.' : ''));
    } finally { setBusy(null); }
  }

  const cannotSave = !canManage || !canSave || Boolean(busy) || !settings || (fundingMode === 'managed' ? !selectedProvider?.managedAvailable : !settings.vaultReady || (!selectedProvider?.hasKey && !apiKey.trim()));

  return <>
    <div className={styles.overlay} onClick={onClose} aria-hidden="true" />
    <section ref={dialog} className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="office-model-title">
      <header className={styles.header}><div><span className={styles.eyebrow}><Sparkles size={12} /> Office model settings</span><h2 id="office-model-title">Choose how your analyst thinks.</h2><p>Add an optional AI interpretation to verified scan evidence. Every assignment keeps its original counts and receipts.</p></div><button type="button" ref={close} className={styles.close} onClick={onClose} aria-label="Close model settings"><X size={16} /></button></header>
      <div className={styles.body}>
        {loading && !settings ? <div className={styles.loading}><Loader2 size={16} className={styles.spin} /> Loading model settings…</div> : !settings ? <div className={`${styles.notice} ${styles.error}`} role="alert"><TriangleAlert size={15} /><div>{error || 'Model settings are unavailable.'}<div style={{ marginTop: 10 }}><button className={styles.button} type="button" onClick={onRetry}>Try again</button></div></div></div> : <form className={styles.form} onSubmit={(event) => { event.preventDefault(); void submit('save'); }}>
          {!canManage && <div className={styles.notice}><LockKeyhole size={14} /><span>The account owner manages API keys and model funding. You can view the current settings here.</span></div>}
          {canManage && !canSave && <div className={styles.notice}><LockKeyhole size={14} /><span>Office beta access is required to save new model settings. You can still select a provider and remove its saved API key.</span></div>}
          <div className={styles.row}>
            <label className={styles.field}><span className={styles.label}>Provider</span><select className={styles.input} value={provider} disabled={!canManage || Boolean(busy)} onChange={(event) => { setProvider(event.target.value as OfficeModelSettingsValue['provider']); setApiKey(''); setFormError(''); setNotice(''); }}>{settings.providers.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select><span className={styles.hint}>Model: {selectedProvider?.model ?? 'Unavailable'}</span></label>
            <label className={styles.field}><span className={styles.label}>Model funding</span><select className={styles.input} value={fundingMode} disabled={!canManage || Boolean(busy)} onChange={(event) => { setFundingMode(event.target.value as OfficeModelSettingsValue['fundingMode']); setApiKey(''); setFormError(''); setNotice(''); }}><option value="byok">Agency API key</option><option value="managed" disabled={!selectedProvider?.managedAvailable}>Office managed{!selectedProvider?.managedAvailable ? ' · unavailable' : ''}</option></select><span className={styles.hint}>{fundingMode === 'byok' ? 'Inference is billed by your API provider.' : 'Uses the available Office model allowance.'}</span></label>
          </div>
          {fundingMode === 'byok' && <>
            {selectedProvider?.hasKey && <div className={styles.savedKey}><KeyRound size={14} /><span>{selectedProvider.label} key saved{selectedProvider.keyLast4 ? ` · ending ${selectedProvider.keyLast4}` : ''}</span>{canManage && <button className={styles.remove} type="button" disabled={Boolean(busy)} onClick={() => void submit('revoke')}>{busy === 'revoke' ? 'Removing…' : 'Remove key'}</button>}</div>}
            {canManage && canSave && <label className={styles.field}><span className={styles.label}>{selectedProvider?.hasKey ? 'Replace API key (optional)' : `${selectedProvider?.label ?? 'Provider'} API key`}</span><input type="password" name="office-provider-api-key" value={apiKey} onChange={(event) => setApiKey(event.target.value)} className={`${styles.input} ${styles.key}`} placeholder={selectedProvider?.hasKey ? 'Leave blank to keep the saved key' : 'Paste your API key'} autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={4096} disabled={!settings.vaultReady || Boolean(busy)} /><span className={styles.hint}>Encrypted before storage. The saved key is never returned to this page. Removing it blocks future jobs that need it.</span></label>}
            {!settings.vaultReady && <div className={styles.notice}><LockKeyhole size={14} /><span>The credential vault is not available yet. API keys cannot be saved until the Office connection is ready.</span></div>}
          </>}
          <div className={styles.budget}><div className={styles.budgetTitle}><ShieldCheck size={14} /> Bounded model usage</div><div className={styles.budgetRows}><div className={styles.budgetItem}><strong>{officeModelMoney(settings.limits.maxCostMicros)}</strong><span>Maximum per assignment</span></div><div className={styles.budgetItem}><strong>{officeModelMoney(settings.limits.dailyCostMicros)}</strong><span>Daily ceiling (UTC)</span></div><div className={styles.budgetItem}><strong>{officeModelMoney(settings.usageToday.costMicros)}</strong><span>Estimated cost today</span></div></div><p className={styles.budgetNote}>{settings.usageToday.reservedMicros > 0 ? `${officeModelMoney(settings.usageToday.reservedMicros)} is reserved for pending or unresolved requests, including holds from earlier days. ` : ''}{(settings.usageToday.inputTokens + settings.usageToday.outputTokens).toLocaleString()} provider tokens recorded today. Cost estimates use the configured provider rates. These limits also apply to agency keys.</p></div>
          <div className={styles.disclosure}><ShieldCheck size={14} /><span>When you select “Add AI interpretation,” the saved scan summary and selected pin evidence are sent to {selectedProvider?.label ?? 'your selected provider'}. Model usage is separate from phone sessions. An agency key never silently switches to Office funding.</span></div>
          {settings.note && <p className={styles.hint}>{settings.note}</p>}
          {formError && <div className={`${styles.notice} ${styles.error}`} role="alert"><TriangleAlert size={14} /><span>{formError}</span></div>}
          {notice && <div className={`${styles.notice} ${styles.success}`} role="status"><Check size={14} /><span>{notice}</span></div>}
          <div className={styles.footer}><button type="button" className={styles.button} onClick={onClose}>Done</button>{canManage && <button type="submit" className={`${styles.button} ${styles.primary}`} disabled={cannotSave}>{busy === 'save' ? <Loader2 size={13} className={styles.spin} /> : <ShieldCheck size={13} />}{busy === 'save' ? 'Saving…' : 'Save model settings'}</button>}</div>
        </form>}
      </div>
    </section>
  </>;
}
