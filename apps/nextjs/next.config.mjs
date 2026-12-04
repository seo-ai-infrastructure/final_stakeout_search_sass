export default {
  transpilePackages: ['@stakeout/db', '@stakeout/core'],
  experimental: { cpus: 2, authInterrupts: true },
  serverExternalPackages: ['@prisma/client', 'bullmq', 'ioredis', 'zipcodes'],
  // The agency offer is a static page kept in public/agency/.
  // The makeup course moved onto its webinar's own page.
  async redirects() {
    return [
      { source: '/dead-webinar', destination: '/webinars/green-grids-dead-phones', permanent: false },
      // A placeholder briefing that SI-001 now covers.
      { source: '/intelligence/cited-from-the-top-of-the-pyramid', destination: '/intelligence/aio-position-zero', permanent: false },
    ];
  },
  async rewrites() {
    return [
      { source: '/agency', destination: '/agency/index.html' },
      // Intelligence SI-001 is a page of its own (its explorer, data and media), kept in public/intelligence/aio-position-zero/.
      { source: '/intelligence/aio-position-zero', destination: '/intelligence/aio-position-zero/index.html' },
      // The Wall of Shame benchmarks page is a static page kept in public/wall-of-shame/.
      { source: '/wall-of-shame', destination: '/wall-of-shame/index.html' },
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
