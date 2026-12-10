/** Apple has explicit remote RPA and code-managed browser capture modes. */
export const APPLE_TEMPLATE_VARIABLES = ['keyword', 'pin_id', 'start_url', 'record_start'] as const;
export type AppleCaptureMode = 'rpa' | 'adb_chrome' | 'adb_focus';
export function appleCaptureMode(env: Record<string, string | undefined> = process.env): AppleCaptureMode | null {
  const mode = env.APPLE_CAPTURE_MODE?.trim().toLowerCase() || 'rpa';
  return mode === 'rpa' || mode === 'adb_chrome' || mode === 'adb_focus' ? mode : null;
}

export type AppleTemplateMetadata = { variables: string[]; keywordKey: string | null };
export type AppleMapsReadiness = { ready: boolean; reason: string | null };

export const missingAppleTemplateVariables = (variables: readonly string[]) =>
  APPLE_TEMPLATE_VARIABLES.filter((key) => !(key === 'start_url' && variables.includes('apple_search_method')) && !variables.includes(key));

/** Configuration readiness only. Firefox Focus and the actual result are checked on the phone. */
export function appleMapsReadiness(
  hasAdbPhone: boolean,
  template: AppleTemplateMetadata | null,
  env: Record<string, string | undefined> = process.env,
): AppleMapsReadiness {
  const blocked = (reason: string): AppleMapsReadiness => ({ ready: false, reason });
  const mode = appleCaptureMode(env);
  if (!mode) return blocked('The Apple Maps capture mode is not supported.');
  // Match capturePoint's defaults exactly: absent DEVICE_TRANSPORT/EVIDENCE_TRANSFER allow ADB.
  if (mode === 'rpa' && (env.SEARCH_MODE ?? 'script').toLowerCase() !== 'rpa')
    return blocked('Apple Maps needs the worker in RPA search mode.');
  if (env.DEVICE_TRANSPORT === 'api' || !hasAdbPhone)
    return blocked('Apple Maps needs an available phone with ADB transport.');
  if (env.EVIDENCE_TRANSFER === 'phone_upload')
    return blocked('Apple Maps needs evidence pulled over ADB, not phone upload.');
  if (mode !== 'rpa') return { ready: true, reason: null };
  if (!template) return blocked('The Apple Maps RPA template could not be read.');
  const missing = missingAppleTemplateVariables(template.variables);
  if (missing.length) return blocked('The Apple Maps RPA template is missing: ' + missing.join(', ') + '.');
  if (!template.keywordKey || !template.variables.includes(template.keywordKey) || (template.variables.includes('apple_search_method') && template.keywordKey !== 'keyword'))
    return blocked('The Apple Maps RPA template has no usable keyword variable.');
  return { ready: true, reason: null };
}

/** A per-capture guard also covers a phone that falls back to the API after the health check. */
export function assertAppleCaptureReady(rpaMode: boolean, templateVars: readonly string[], mode: AppleCaptureMode | null = 'rpa') {
  if (!mode) throw new Error('APPLE_CAPTURE_MODE_INVALID the configured Apple capture mode is unsupported');
  if (!rpaMode)
    throw new Error('RPA_APPLE_REQUIRES_ADB Apple Maps requires ADB evidence capture');
  if (mode !== 'rpa') return;
  const missing = missingAppleTemplateVariables(templateVars);
  if (missing.length)
    throw new Error('RPA_APPLE_TEMPLATE_INVALID the Apple Maps template is missing: ' + missing.join(', '));
}
