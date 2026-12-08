/** Scan types by the name people see. */
export const SURFACE_LABEL: Record<string, string> = {
  mobile_chrome: 'Mobile Search',
  mobile_maps: 'Google Maps app',
  mobile_google: 'Google app',
  mobile_conversation: 'Google AI Conversation (canary)',
  mobile_apple: 'Apple Maps',
  desktop_aimode: 'Desktop AI Mode',
};
export const surfaceLabel = (targetType: string) => SURFACE_LABEL[targetType] ?? targetType.replaceAll('_', ' ');
