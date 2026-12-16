export default {
  // Trace the invite-only office assets into its Node function without publishing them as public files.
  outputFileTracingIncludes: {
    '/api/serp-xray': ['./src/lib/serp-xray-assets/**/*'],
    '/api/serp-xray/download': ['./src/lib/serp-xray-assets/**/*'],
    '/office-demo/**': ['./src/office-demo/assets/**/*'],
    '/share/*/report-v2': ['./src/lib/private-reports/assets/**/*'],
    '/scans/*/report-v2': ['./src/lib/private-reports/assets/**/*'],
    '/scans/*/report-v2/**': ['./src/lib/private-reports/assets/**/*'],
  },
  transpilePackages: ['@stakeout/db', '@stakeout/core'],
  experimental: { cpus: 2, authInterrupts: true },
  serverExternalPackages: ['@prisma/client', '@stakeout/report-renderer', 'bullmq', 'ioredis', 'zipcodes'],
  // The makeup course moved onto its webinar's own page.
  async redirects() {
    return [
      { source: '/dead-webinar', destination: '/webinars/green-grids-dead-phones', permanent: false },
      // A placeholder briefing that SI-001 now covers.
      { source: '/intelligence/cited-from-the-top-of-the-pyramid', destination: '/intelligence/aio-position-zero', permanent: false },
      { source: '/intelligence/aio-position-zero/index.html', destination: '/intelligence/aio-position-zero', permanent: false },
      { source: '/intelligence/local-ai-visibility/index.html', destination: '/intelligence/local-ai-visibility', permanent: false },
      { source: '/agency/index.html', destination: '/agency', permanent: false },
      { source: '/wall-of-shame/index.html', destination: '/wall-of-shame', permanent: false },
    ];
  },
  async rewrites() {
    return [
      // Standalone marketing pages now use static Next shells for account-aware navigation;
      // their original content, explorers, data and media remain in public/.
      // How an AI app finds the sign-in for the MCP server (RFC 9728 and RFC 8414). Each is served at
      // the root and with the MCP server's path after it, since apps look in both places.
      { source: '/.well-known/oauth-protected-resource', destination: '/api/oauth/resource' },
      { source: '/.well-known/oauth-protected-resource/:path*', destination: '/api/oauth/resource' },
      { source: '/.well-known/oauth-authorization-server', destination: '/api/oauth/server' },
      { source: '/.well-known/oauth-authorization-server/:path*', destination: '/api/oauth/server' },
      { source: '/.well-known/openid-configuration', destination: '/api/oauth/server' },
    ];
  },
};
