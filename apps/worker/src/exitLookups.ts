import { shellQuote } from '@stakeout/core/runner';

type PhoneShell = (command: string, timeoutMs: number) => Promise<string>;

// Both sides of a shell pipeline run concurrently, in one ADB stream. The
// right side starts its own lookup before reading the left side's output.
// Only that side writes the final frame, so even multiline responses cannot
// interleave. A failed curl's partial body is discarded before trying wget.
export async function readExitLookups(run: PhoneShell, ipinfoUrl: string, ipapiUrl: string) {
  const command = String.raw`
lookup() {
  if body=$(curl -s --max-time 12 "$1" 2>/dev/null) || body=$(wget -qO- -T 12 "$1" 2>/dev/null); then
    printf '%s' "$body" | base64 | tr -d '\r\n'
  fi
}
lookup ${shellQuote(ipinfoUrl)} | {
  api=$(lookup ${shellQuote(ipapiUrl)} </dev/null)
  info=$(cat)
  printf 'ipinfo:%s\nipapi:%s\nend\n' "$info" "$api"
}`;
  const empty = { ipinfo: '', ipapi: '' };
  // Keep the existing 12s per client and a single 25s outer ADB budget.
  const output = await run(command, 25_000).catch(() => '');
  const frame = /^ipinfo:([A-Za-z0-9+/=]*)\r?\nipapi:([A-Za-z0-9+/=]*)\r?\nend(?:\r?\n)?$/.exec(output);
  if (!frame) return empty;
  const info = Buffer.from(frame[1], 'base64');
  const api = Buffer.from(frame[2], 'base64');
  if (info.toString('base64') !== frame[1] || api.toString('base64') !== frame[2]) return empty;
  return { ipinfo: info.toString('utf8').trim(), ipapi: api.toString('utf8').trim() };
}
