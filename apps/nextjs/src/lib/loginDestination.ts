const DEFAULT_DESTINATION = '/scans';
const INTERNAL_ORIGIN = 'https://www.stakeoutsearch.com';
const ALLOWED_PATHS = [
  '/scans',
  '/new-scan',
  '/admin',
  '/profiles',
  '/oauth/authorize',
  '/webinars',
  '/dead-webinar',
  '/prospects',
  '/services',
  '/learn',
  '/intelligence',
  '/intelligence-lab/ai-conversations',
];

/**
 * A single return path shared by the server's session redirect and the browser's login form.
 * Accept only known, root-relative site destinations. Duplicate `next` parameters are ambiguous
 * and fall back to scans, whether read by Next's server props or URLSearchParams.getAll().
 */
export function loginDestination(requested: unknown): string {
  const value = Array.isArray(requested) && requested.length === 1 ? requested[0] : requested;
  if (
    typeof value !== 'string' ||
    !value.startsWith('/') ||
    value.startsWith('//') ||
    /[\\\u0000-\u0020\u007f]/.test(value)
  ) return DEFAULT_DESTINATION;

  try {
    const rawPath = value.split(/[?#]/, 1)[0];
    // Avoid browser/server disagreement over encoded path separators or traversal segments.
    if (/%(?:2f|5c)/i.test(rawPath)) return DEFAULT_DESTINATION;
    const decodedPath = decodeURIComponent(rawPath);
    if (
      /[\\\u0000-\u0020\u007f]/.test(decodedPath) ||
      decodedPath.split('/').some((segment) => segment === '.' || segment === '..')
    ) return DEFAULT_DESTINATION;

    const destination = new URL(value, INTERNAL_ORIGIN);
    if (
      destination.origin !== INTERNAL_ORIGIN ||
      destination.pathname !== '/private/chrome-reports' &&
      destination.pathname !== '/pocket-test/audit' &&
      !ALLOWED_PATHS.some((path) => destination.pathname === path || destination.pathname.startsWith(path + '/'))
    ) return DEFAULT_DESTINATION;

    return destination.pathname + destination.search + destination.hash;
  } catch {
    return DEFAULT_DESTINATION;
  }
}
