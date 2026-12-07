/** Keep the shared client selection when moving between products in this account. */
export function productHref(href: string, client: string): string {
  if (!client || !['/scans', '/office', '/profiles', '/services', '/intelligence'].some((path) => href === path || href.startsWith(path + '?'))) return href;
  const url = new URL(href, 'https://stakeout.invalid');
  url.searchParams.set('client', client);
  return url.pathname + url.search + url.hash;
}

export function clientWorkspaceHref(pathname: string, client: string): string {
  const path = pathname === '/office' || pathname.startsWith('/office/') ? '/office' : '/scans';
  return client ? path + '?client=' + encodeURIComponent(client) : path;
}
