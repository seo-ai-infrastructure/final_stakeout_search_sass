import { shellQuote } from '@stakeout/core/runner';

type PhoneShell = (command: string, timeoutMs: number) => Promise<string>;
type ExitLookups = { ipinfo: string; ipapi: string };
const begin = '__STAKEOUT_EXIT_BEGIN__';
const end = '__STAKEOUT_EXIT_END__';

// ADB can add banners around the command output. Only one contiguous frame
// is valid. Ignore unrelated banners but reject a partial or second record.
function decodeFrame(output: string): ExitLookups | null {
  const lines = output.split(/\r*\n/);
  const start = lines.indexOf(begin);
  if (start < 0 || lines[start + 3] !== end) return null;
  for (const [i, line] of lines.entries()) {
    if (i >= start && i <= start + 3) continue;
    if (line.includes(begin) || line.includes(end) || /^\s*(ipinfo|ipapi):/.test(line)) return null;
  }
  const info = /^ipinfo:([A-Za-z0-9+/=]*)$/.exec(lines[start + 1]);
  const api = /^ipapi:([A-Za-z0-9+/=]*)$/.exec(lines[start + 2]);
  if (!info || !api) return null;
  const first = Buffer.from(info[1], 'base64');
  const second = Buffer.from(api[1], 'base64');
  if (first.toString('base64') !== info[1] || second.toString('base64') !== api[1]) return null;
  return { ipinfo: first.toString('utf8').trim(), ipapi: second.toString('utf8').trim() };
}

// Replace a failed client's entire body, including any partial JSON.
function lookupScript(seconds: number) {
  if (!Number.isSafeInteger(seconds) || seconds <= 0) throw new Error('Invalid exit lookup timeout');
  return String.raw`
lookup() {
  body=$(curl -fs --max-time ${seconds} "$1" 2>/dev/null) || {
    # curl -f returns 22 for a provider HTTP error. Do not retry a refusal.
    [ "$?" -ne 22 ] || return 0
    body=$(wget -qO- -T ${seconds} "$1" 2>/dev/null) || return 0
  }
  printf '%s' "$body"
}`;
}

export function deviceGetCommand(url: string, seconds: number) {
  return `${lookupScript(seconds)}\nlookup ${shellQuote(url)}`;
}

// Both sides of a shell pipeline run concurrently, in one ADB stream. The
// right side starts its own lookup before reading the left side's output.
// Only that side writes the final frame, so even multiline responses cannot
// interleave.
export async function readExitLookups(
  run: PhoneShell, ipinfoUrl: string, ipapiUrl: string, rescue?: () => Promise<ExitLookups>,
): Promise<ExitLookups> {
  const command = String.raw`${lookupScript(12)}
command -v base64 >/dev/null && command -v cat >/dev/null || exit 0
# A broken encoder must invalidate the frame, never look like an empty reply.
encoded() { lookup "$1" | base64 -w 0 || printf '!'; }
encoded ${shellQuote(ipinfoUrl)} | {
  api=$(encoded ${shellQuote(ipapiUrl)} </dev/null)
  info=$(cat)
  printf '\n${begin}\nipinfo:%s\nipapi:%s\n${end}\n' "$info" "$api"
}`;
  const empty = { ipinfo: '', ipapi: '' };
  // Leave six seconds for ADB after the two 12s client budgets. Only a fast
  // framing failure warrants a sequential read, never slow or failed ADB.
  const started = Date.now();
  const output = await run(command, 30_000).catch(() => null);
  if (output === null) return empty;
  const pair = decodeFrame(output);
  if (pair) return pair;
  return rescue && Date.now() - started < 12_000 ? rescue() : empty;
}
