// The mobile map-first Overview puts its primary business immediately after the map
// credits. Related results can contain identical rating lines and action buttons.
export function firstOverviewMapCard(text: string | null | undefined, roster: unknown): string | null {
  if (!text || !Array.isArray(roster) || typeof roster[0] !== 'string') return null;
  const match = /^Map of [^\n]+\nExpand map\nMap data ©\d{4} Google\nTerms\n([^\n]+?) Rated [0-5](?:\.\d+)? out of 5, [\d,]+ reviews?\.[^\n]*\nCall\nDirections\nWebsite(?:\n|$)/i.exec(text.replace(/\r\n/g, '\n').trim());
  const name = match?.[1].trim();
  return name && name.toLowerCase() === roster[0].trim().toLowerCase() ? name : null;
}
