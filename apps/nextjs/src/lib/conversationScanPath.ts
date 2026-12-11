export const CONVERSATION_SCAN_PATH = '/new-scan?surface=mobile_conversation';

export const CONVERSATION_SCAN_REQUEST_HEADER = 'x-stakeout-loop-launch';

export function requestsConversationScan(surface: string | string[] | undefined) {
  return Array.isArray(surface) ? surface.includes('mobile_conversation') : surface === 'mobile_conversation';
}
