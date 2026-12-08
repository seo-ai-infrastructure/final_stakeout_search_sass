'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Cloud, KeyRound, Loader2, LockKeyhole, ShieldCheck, Sparkles, TriangleAlert, X } from 'lucide-react';
import type { OfficeAnthropicConnection, OfficeConnectionCheck, OfficeGoogleConnection, OfficeModelSettings as OfficeModelSettingsValue } from '@stakeout/core/officeModelTypes';
import styles from './OfficeModelSettings.module.css';

export type { OfficeModelSettings as OfficeModelSettingsValue } from '@stakeout/core/officeModelTypes';

function savedGoogleConnection(settings: OfficeModelSettingsValue | null): OfficeGoogleConnection | undefined {
  return settings?.providers.find((item) => item.id === 'google')?.google
    ?? (settings?.provider === 'google' && settings.fundingMode === 'byok' ? settings.google : undefined);
}

function savedAnthropicConnection(settings: OfficeModelSettingsValue | null): OfficeAnthropicConnection | undefined {
  return settings?.providers.find((item) => item.id === 'anthropic')?.anthropic
    ?? (settings?.provider === 'anthropic' && settings.fundingMode === 'byok' ? settings.anthropic : undefined);
}

function availableModels(settings: OfficeModelSettingsValue | null, provider: OfficeModelSettingsValue['provider'], fundingMode: OfficeModelSettingsValue['fundingMode'], googleMode: OfficeGoogleConnection['mode']) {
  const models = settings?.providers.find((item) => item.id === provider)?.models ?? [];
  if (provider !== 'google') return models;
  const mode = fundingMode === 'byok' ? googleMode
    : settings?.provider === 'google' && settings.fundingMode === 'managed' ? settings.google?.mode : undefined;
  // Until a managed connection's scope is known, offer only models supported by both scopes.
  return models.filter((item) => mode ? item.googleModes?.includes(mode)
    : item.googleModes?.includes('express') && item.googleModes.includes('project'));
}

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
  const [model, setModel] = useState(settings?.model ?? settings?.providers.find((item) => item.id === settings.provider)?.model ?? '');
  const [fundingMode, setFundingMode] = useState<OfficeModelSettingsValue['fundingMode']>(settings?.fundingMode ?? 'byok');
  const [apiKey, setApiKey] = useState('');
  const initialGoogle = savedGoogleConnection(settings);
  const [googleMode, setGoogleMode] = useState<OfficeGoogleConnection['mode']>(initialGoogle?.mode ?? 'express');
  const [googleProjectId, setGoogleProjectId] = useState(initialGoogle?.mode === 'project' ? initialGoogle.projectId : '');
  const [anthropicWorkspaceId, setAnthropicWorkspaceId] = useState(savedAnthropicConnection(settings)?.workspaceId ?? '');
  const [busy, setBusy] = useState<'save' | 'revoke' | 'check' | null>(null);
  const [connectionCheck, setConnectionCheck] = useState<OfficeConnectionCheck | null>(null);
  const checkRequest = useRef<AbortController | null>(null);
  const [formError, setFormError] = useState('');
  const [notice, setNotice] = useState('');
  const close = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLElement>(null);
  const hydrated = useRef(Boolean(settings));
  const closeRef = useRef(onClose); closeRef.current = onClose;
  const selectedProvider = settings?.providers.find((item) => item.id === provider);
  const supportedModels = availableModels(settings, provider, fundingMode, googleMode);
  const storedGoogle = savedGoogleConnection(settings);
  const google: OfficeGoogleConnection = googleMode === 'project'
    ? { mode: 'project', projectId: googleProjectId.trim(), location: 'global' }
    : { mode: 'express' };
  const googleConnectionChanged = provider === 'google' && fundingMode === 'byok' && Boolean(selectedProvider?.hasKey)
    && (storedGoogle?.mode !== google.mode || (google.mode === 'project' && (storedGoogle?.mode !== 'project' || storedGoogle.projectId !== google.projectId)));
  const needsGoogleKey = googleConnectionChanged && !apiKey.trim();
  const anthropicConnectionChanged = provider === 'anthropic' && fundingMode === 'byok'
    && anthropicWorkspaceId.trim() !== (savedAnthropicConnection(settings)?.workspaceId ?? '');
  const savedClaudeSelected = provider === 'anthropic' && settings?.provider === 'anthropic'
    && model === settings.model && fundingMode === settings.fundingMode && !apiKey.trim() && !anthropicConnectionChanged;
  const canCheck = canManage && canSave && !busy && savedClaudeSelected && Boolean(settings?.ready);

  useEffect(() => { setConnectionCheck(null); }, [provider, model, fundingMode, apiKey, anthropicWorkspaceId]);
  useEffect(() => () => { checkRequest.current?.abort(); }, []);

  function restoreGoogle(value: OfficeModelSettingsValue | null) {
    const saved = savedGoogleConnection(value);
    setGoogleMode(saved?.mode ?? 'express');
    setGoogleProjectId(saved?.mode === 'project' ? saved.projectId : '');
  }

  useEffect(() => {
    if (settings && !hydrated.current) { setProvider(settings.provider); setModel(settings.model); setFundingMode(settings.fundingMode); restoreGoogle(settings); setAnthropicWorkspaceId(savedAnthropicConnection(settings)?.workspaceId ?? ''); hydrated.current = true; }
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
    if (action === 'save' && !supportedModels.some((item) => item.id === model)) { setFormError('Choose a supported model for this provider.'); return; }
    if (action === 'save' && provider === 'google' && fundingMode === 'byok') {
      if (google.mode === 'project' && !google.projectId) { setFormError('Enter the Google Cloud project ID that matches your API key.'); return; }
      if (needsGoogleKey) { setFormError('Paste a matching replacement API key when changing the Google connection type or project.'); return; }
    }
    if (action === 'save' && provider === 'anthropic' && fundingMode === 'byok' && anthropicWorkspaceId.trim()
      && !/^wrkspc_[A-Za-z0-9]+$/.test(anthropicWorkspaceId.trim())) { setFormError('Use the workspace ID beginning with wrkspc_ from Claude Console → Workspaces.'); return; }
    const suppliedKey = apiKey.trim();
    setApiKey(''); setBusy(action); setFormError(''); setNotice(''); setConnectionCheck(null);
    try {
      const response = await fetch('/api/office/model-settings', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(action === 'revoke' ? { action, provider } : { action, provider, model, fundingMode,
          ...(provider === 'google' && fundingMode === 'byok' ? { google } : {}),
          ...(provider === 'anthropic' && fundingMode === 'byok' ? { anthropic: anthropicWorkspaceId.trim() ? { workspaceId: anthropicWorkspaceId.trim() } : null } : {}),
          ...(suppliedKey ? { apiKey: suppliedKey } : {}),
        }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok || !body.settings) throw new Error(typeof body.error === 'string' ? body.error : 'The model settings could not be saved.');
      const saved = body.settings as OfficeModelSettingsValue;
      setProvider(saved.provider); setModel(saved.model); setFundingMode(saved.fundingMode);
      restoreGoogle(saved);
      setAnthropicWorkspaceId(savedAnthropicConnection(saved)?.workspaceId ?? '');
      onSaved(saved);
      setNotice(action === 'revoke' ? 'Stored API key removed.' : saved.provider === 'anthropic' ? 'Settings saved. Check Claude model access before assigning AI work.' : 'Settings saved. Provider access is checked when an AI assignment runs.');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'The settings could not be saved.';
      setFormError(message + (suppliedKey ? ' Re-enter the API key to try saving it again.' : ''));
    } finally { setBusy(null); }
  }

  async function checkConnection() {
    if (!canCheck) return;
    const controller = new AbortController();
    checkRequest.current?.abort(); checkRequest.current = controller;
    setBusy('check'); setFormError(''); setNotice(''); setConnectionCheck(null);
    try {
      const response = await fetch('/api/office/model-settings', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify({ action: 'check', provider: 'anthropic' }),
      });
      const body = await response.json().catch(() => ({}));
      if (controller.signal.aborted) return;
      if (!response.ok || !body.check) throw new Error(typeof body.error === 'string' ? body.error : 'The connection check could not finish.');
      setConnectionCheck(body.check as OfficeConnectionCheck);
    } catch (cause) {
      if (!controller.signal.aborted) setFormError(cause instanceof Error ? cause.message : 'The connection check could not finish.');
    } finally { if (!controller.signal.aborted) setBusy(null); }
  }

  const cannotSave = !canManage || !canSave || Boolean(busy) || !settings
    || !supportedModels.some((item) => item.id === model)
    || (fundingMode === 'managed' ? !selectedProvider?.managedAvailable : !settings.vaultReady || (!selectedProvider?.hasKey && !apiKey.trim()))
    || (provider === 'google' && fundingMode === 'byok' && (needsGoogleKey || (google.mode === 'project' && !google.projectId)));

  return <>
    <div className={styles.overlay} onClick={onClose} aria-hidden="true" />
    <section ref={dialog} className={styles.dialog} role="dialog" aria-modal="true" aria-labelledby="office-model-title">
      <header className={styles.header}><div><span className={styles.eyebrow}><Sparkles size={12} /> Office model settings</span><h2 id="office-model-title">Choose how your analyst thinks.</h2><p>Add an optional AI interpretation to verified scan evidence. Every assignment keeps its original counts and receipts.</p></div><button type="button" ref={close} className={styles.close} onClick={onClose} aria-label="Close model settings"><X size={16} /></button></header>
      <div className={styles.body}>
        {loading && !settings ? <div className={styles.loading}><Loader2 size={16} className={styles.spin} /> Loading model settings…</div> : !settings ? <div className={`${styles.notice} ${styles.error}`} role="alert"><TriangleAlert size={15} /><div>{error || 'Model settings are unavailable.'}<div style={{ marginTop: 10 }}><button className={styles.button} type="button" onClick={onRetry}>Try again</button></div></div></div> : <form className={styles.form} onSubmit={(event) => { event.preventDefault(); void submit('save'); }}>
          {!canManage && <div className={styles.notice}><LockKeyhole size={14} /><span>The account owner manages API keys and model funding. You can view the current settings here.</span></div>}
          {canManage && !canSave && <div className={styles.notice}><LockKeyhole size={14} /><span>Office beta access is required to save new model settings. You can still select a provider and remove its saved API key.</span></div>}
          <div className={styles.row}>
            <label className={styles.field}><span className={styles.label}>Provider</span><select className={styles.input} value={provider} disabled={!canManage || Boolean(busy)} onChange={(event) => {
              const next = event.target.value as OfficeModelSettingsValue['provider'];
              const remembered = settings.providers.find((item) => item.id === next)?.model;
              const options = availableModels(settings, next, fundingMode, next === 'google' ? savedGoogleConnection(settings)?.mode ?? 'express' : googleMode);
              setProvider(next); setModel(options.some((item) => item.id === remembered) ? remembered! : options[0]?.id ?? '');
              if (next === 'google') restoreGoogle(settings);
              if (next === 'anthropic') setAnthropicWorkspaceId(savedAnthropicConnection(settings)?.workspaceId ?? '');
              setApiKey(''); setFormError(''); setNotice('');
            }}>{settings.providers.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select><span className={styles.hint}>Choose a provider and a supported model.</span></label>
            <label className={styles.field}><span className={styles.label}>Model funding</span><select className={styles.input} value={fundingMode} disabled={!canManage || Boolean(busy)} onChange={(event) => {
              const next = event.target.value as OfficeModelSettingsValue['fundingMode'];
              const options = availableModels(settings, provider, next, googleMode);
              setFundingMode(next); if (!options.some((item) => item.id === model)) setModel(options[0]?.id ?? '');
              setApiKey(''); setFormError(''); setNotice('');
            }}><option value="byok">Agency API key</option><option value="managed" disabled={!selectedProvider?.managedAvailable}>Office managed{!selectedProvider?.managedAvailable ? ' · unavailable' : ''}</option></select><span className={styles.hint}>{fundingMode === 'byok' ? 'Inference is billed by your API provider.' : 'Uses the available Office model allowance.'}</span></label>
          </div>
          {provider === 'google' && <div className={styles.googleConnection}>
            <h3><Cloud size={14} /> Google Cloud</h3>
            <p className={styles.hint}>Match the connection type to your Google Cloud API key. Agent Garden templates and deployed agents require a separate Office integration.</p>
            {fundingMode === 'byok' ? <>
              <label className={styles.field}><span className={styles.label}>Google connection type</span><select className={styles.input} value={googleMode} disabled={!canManage || !canSave || Boolean(busy)} onChange={(event) => {
                const next = event.target.value as OfficeGoogleConnection['mode'];
                const options = availableModels(settings, provider, fundingMode, next);
                const replacement = options.some((item) => item.id === model) ? null : options[0];
                setGoogleMode(next); if (replacement) setModel(replacement.id); else if (!options.length) setModel('');
                setApiKey(''); setFormError(''); setNotice(replacement ? `Model selection updated to ${replacement.label} for this connection type. Save to apply the changes.` : '');
              }}><option value="express">Express API key</option><option value="project">Google Cloud project API key</option></select></label>
              {google.mode === 'project' ? <>
                <label className={styles.field}><span className={styles.label}>Google Cloud project ID</span><input className={`${styles.input} ${styles.key}`} type="text" name="office-google-project-id" value={googleProjectId} onChange={(event) => { setGoogleProjectId(event.target.value); setApiKey(''); setFormError(''); }} placeholder="your-google-cloud-project" maxLength={100} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} disabled={!canManage || !canSave || Boolean(busy)} /><span className={styles.hint}>Use the project ID, rather than its display name. The API key must match this Google Cloud project.</span></label>
                <p className={styles.hint}><strong>Location: Global.</strong> Project connections currently use the global location.</p>
              </> : <p className={styles.hint}>Use the API key issued for your Express connection. For a key associated with a specific Google Cloud project, choose “Google Cloud project API key” and enter that project’s ID.</p>}
              {googleConnectionChanged && <p className={styles.connectionChange}><KeyRound size={12} />Changing the connection type or project requires a matching replacement API key. The saved key will be kept only when the connection details stay the same.</p>}
            </> : <p className={styles.hint}>The Office-managed Google connection is configured by Stakeout. Its project settings are separate from your agency key.</p>}
          </div>}
          {provider === 'anthropic' && <div className={styles.googleConnection}>
            <h3><KeyRound size={14} /> Claude workspace</h3>
            {fundingMode === 'byok' ? <>
              <label className={styles.field}><span className={styles.label}>Claude workspace ID</span><input className={`${styles.input} ${styles.key}`} type="text" name="office-claude-workspace-id" value={anthropicWorkspaceId} onChange={(event) => { setAnthropicWorkspaceId(event.target.value); setFormError(''); setNotice(''); }} placeholder="wrkspc_…" maxLength={128} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} disabled={!canManage || !canSave || Boolean(busy)} /><span className={styles.hint}>Find this in Claude Console → Workspaces. Organization-scoped API keys require it. Leave blank only when the API key is already scoped to one workspace.</span></label>
              <p className={styles.hint}>Claude uses this workspace’s permissions and billing. You can keep your saved API key when updating its workspace.</p>
              {anthropicConnectionChanged && selectedProvider?.hasKey && <p className={styles.connectionChange}><KeyRound size={12} />Save to apply this workspace to new assignments. Queued work using the previous connection may need to be assigned again.</p>}
            </> : <p className={styles.hint}>The Office-managed Claude workspace is configured by Stakeout.</p>}
          </div>}
          <label className={styles.field}><span className={styles.label}>Model</span><select className={styles.input} value={model} onChange={(event) => { setModel(event.target.value); setFormError(''); setNotice(''); }} disabled={!canManage || !canSave || Boolean(busy) || !supportedModels.length}>{!supportedModels.length && <option value="">No supported models available</option>}{supportedModels.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select><span className={styles.hint}>{provider === 'google' ? 'The list shows models Office supports for this connection type. Other Model Garden partner models and deployed models need additional connection support and enablement.' : 'This model is used for the optional interpretation step. Verified scan measurements stay the same.'}</span></label>
          {fundingMode === 'byok' && <>
            {selectedProvider?.hasKey && <div className={styles.savedKey}><KeyRound size={14} /><span>{selectedProvider.label} key saved{selectedProvider.keyLast4 ? ` · ending ${selectedProvider.keyLast4}` : ''}</span>{canManage && <button className={styles.remove} type="button" disabled={Boolean(busy)} onClick={() => void submit('revoke')}>{busy === 'revoke' ? 'Removing…' : 'Remove key'}</button>}</div>}
            {canManage && canSave && <label className={styles.field}><span className={styles.label}>{googleConnectionChanged ? 'Matching replacement API key' : selectedProvider?.hasKey ? 'Replace API key (optional)' : provider === 'google' ? googleMode === 'express' ? 'Express API key' : 'Google Cloud project API key' : `${selectedProvider?.label ?? 'Provider'} API key`}</span><input type="password" name="office-provider-api-key" value={apiKey} onChange={(event) => setApiKey(event.target.value)} className={`${styles.input} ${styles.key}`} placeholder={googleConnectionChanged ? 'Paste the key that matches these connection details' : selectedProvider?.hasKey ? 'Leave blank to keep the saved key' : 'Paste your API key'} autoComplete="new-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} maxLength={4096} disabled={!settings.vaultReady || Boolean(busy)} /><span className={styles.hint}>Encrypted before storage. The saved key is never returned to this page. Removing it blocks future jobs that need it.</span></label>}
            {!settings.vaultReady && <div className={styles.notice}><LockKeyhole size={14} /><span>The credential vault is not available yet. API keys cannot be saved until the Office connection is ready.</span></div>}
          </>}
          {provider === 'anthropic' && canManage && <div className={styles.connectionCheck}>
            <div><strong>Check saved Claude connection</strong><p className={styles.hint}>Checks access to the selected model without generating an answer or sending scan evidence. Billing and answer generation are checked when an AI assignment runs.</p></div>
            <button type="button" className={styles.button} disabled={!canCheck} onClick={() => void checkConnection()}>{busy === 'check' ? <Loader2 size={13} className={styles.spin} /> : <ShieldCheck size={13} />}{busy === 'check' ? 'Checking…' : 'Check Claude connection'}</button>
            {!savedClaudeSelected && <p className={styles.hint}>Save your Claude settings before checking the connection.</p>}
            {connectionCheck && <div className={`${styles.notice} ${connectionCheck.status === 'accessible' ? styles.success : styles.error}`} role="status">{connectionCheck.status === 'accessible' ? <Check size={14} /> : <TriangleAlert size={14} />}<div><strong>{connectionCheck.status === 'accessible' ? 'Model access checked' : 'Connection needs attention'}</strong><p>{connectionCheck.reason}</p>{connectionCheck.providerError && <p className={styles.hint}>Provider HTTP {connectionCheck.providerError.httpStatus} · {connectionCheck.providerError.category.replaceAll('_', ' ')}</p>}</div></div>}
          </div>}
          <div className={styles.budget}><div className={styles.budgetTitle}><ShieldCheck size={14} /> Bounded model usage</div><div className={styles.budgetRows}><div className={styles.budgetItem}><strong>{officeModelMoney(settings.limits.maxCostMicros)}</strong><span>Maximum per assignment</span></div><div className={styles.budgetItem}><strong>{officeModelMoney(settings.limits.dailyCostMicros)}</strong><span>Daily ceiling (UTC)</span></div><div className={styles.budgetItem}><strong>{officeModelMoney(settings.usageToday.costMicros)}</strong><span>Estimated cost today</span></div></div><p className={styles.budgetNote}>{settings.usageToday.reservedMicros > 0 ? `${officeModelMoney(settings.usageToday.reservedMicros)} is reserved for pending or unresolved requests, including holds from earlier days. ` : ''}{(settings.usageToday.inputTokens + settings.usageToday.outputTokens).toLocaleString()} provider tokens recorded today. Estimates use configured rates before promotional credits or discounts. These limits also apply to agency keys.</p></div>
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
