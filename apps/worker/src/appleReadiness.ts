/** Apple runs through its RPA template and ADB evidence capture; there is no script runner. */
export const APPLE_TEMPLATE_VARIABLES = ['keyword', 'pin_id', 'start_url', 'record_start'] as const;

export type AppleTemplateMetadata = { variables: string[]; keywordKey: string | null };
export type AppleMapsReadiness = { ready: boolean; reason: string | null };

export const missingAppleTemplateVariables = (variables: readonly string[]) =>
  APPLE_TEMPLATE_VARIABLES.filter((key) => !variables.includes(key));

/** Configuration readiness only. Firefox Focus and the actual result are checked on the phone. */
export function appleMapsReadiness(
  hasAdbPhone: boolean,
  template: AppleTemplateMetadata | null,
  env: Record<string, string | undefined> = process.env,
): AppleMapsReadiness {
  const blocked = (reason: string): AppleMapsReadiness => ({ ready: false, reason });
  // Match capturePoint's defaults exactly: absent DEVICE_TRANSPORT/EVIDENCE_TRANSFER allow ADB.
  if ((env.SEARCH_MODE ?? 'script').toLowerCase() !== 'rpa')
    return blocked('Apple Maps needs the worker in RPA search mode.');
  if (env.DEVICE_TRANSPORT === 'api' || !hasAdbPhone)
    return blocked('Apple Maps needs an available phone with ADB transport.');
  if (env.EVIDENCE_TRANSFER === 'phone_upload')
    return blocked('Apple Maps needs evidence pulled over ADB, not phone upload.');
  if (!template) return blocked('The Apple Maps RPA template could not be read.');
  const missing = missingAppleTemplateVariables(template.variables);
  if (missing.length) return blocked('The Apple Maps RPA template is missing: ' + missing.join(', ') + '.');
  if (!template.keywordKey || !template.variables.includes(template.keywordKey))
    return blocked('The Apple Maps RPA template has no usable keyword variable.');
  return { ready: true, reason: null };
}

/** A per-capture guard also covers a phone that falls back to the API after the health check. */
export function assertAppleCaptureReady(rpaMode: boolean, templateVars: readonly string[]) {
  if (!rpaMode)
    throw new Error('RPA_APPLE_REQUIRES_ADB Apple Maps requires RPA search mode with ADB evidence capture');
  const missing = missingAppleTemplateVariables(templateVars);
  if (missing.length)
    throw new Error('RPA_APPLE_TEMPLATE_INVALID the Apple Maps template is missing: ' + missing.join(', '));
}
