/** Read the selected, verified publication and ignore unrelated patents in citation tables. */
export function parsePublication(text: string, number: string, family: string) {
  if (text.match(/<dd itemprop="publicationNumber">\s*([A-Z0-9]+)\s*<\/dd>/)?.[1] !== number ||
      text.match(/<h2>\s*ID=(\d+)\s*<\/h2>/)?.[1] !== family) return null;
  const status = text.match(/<dd itemprop="legalStatusIfi"[^>]*>\s*<span itemprop="status">([^<>]{1,100})<\/span>/)?.[1]?.trim();
  if (!status) return null;
  const publications: { id: string; date: string }[] = [];
  for (const row of text.matchAll(/<tr itemprop="(?:pubs|docdbFamily)"[^>]*>([\s\S]*?)<\/tr>/g)) {
    const id = row[1].match(/itemprop="publicationNumber">\s*([A-Z]{2}[A-Z0-9]{5,20})\s*</)?.[1];
    const date = row[1].match(/itemprop="publicationDate">\s*(\d{4}-\d{2}-\d{2})\s*</)?.[1];
    if (id && date && !publications.some(p => p.id === id)) publications.push({ id, date });
  }
  if (!publications.some(p => p.id === number)) return null;
  return { status, publications, checked: new Date().toISOString() };
}

export async function checkPublication(number: string, family: string) {
  if (!/^[A-Z]{2}[A-Z0-9]{5,20}$/.test(number) || !/^\d{1,12}$/.test(family)) return null;
  const r = await fetch('https://patents.google.com/patent/' + number + '/en', {
    redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(9000), credentials: 'omit',
  });
  if (!r.ok || !r.body || !r.headers.get('content-type')?.includes('text/html')) return null;
  const reader = r.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    if ((size += chunk.value.length) > 8 * 1024 * 1024) {
      await reader.cancel();
      return null;
    }
    parts.push(chunk.value);
  }
  return parsePublication(Buffer.concat(parts).toString('utf8'), number, family);
}
