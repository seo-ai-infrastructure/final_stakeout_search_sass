import { plainLetters } from './locations';

/** Decode numeric references in captured labels as plain text, once, and decorative letters as plain ones. Preserve raw receipts. */
export function listingLabel(raw: string): string {
  if (!raw.includes('&#')) return plainLetters(raw);
  return raw.replace(/&#(x[0-9a-f]{1,6}|[0-9]{1,7});/gi, (match, digits: string) => {
    const code = /^x/i.test(digits) ? Number.parseInt(digits.slice(1), 16) : Number(digits);
    if (code < 32 || code > 0x10ffff || (code >= 0x7f && code <= 0x9f) ||
        (code >= 0xd800 && code <= 0xdfff)) return match;
    const ch = String.fromCodePoint(code);
    // Styled letters used by Maps are searchable under the regular alphabet.
    return code >= 0x1d400 && code <= 0x1d7ff ? ch.normalize('NFKC') : ch;
  });
}

/** If the actual listing occurs, a longer branch name must remain independently selectable. */
export function leaderboardTarget(name: string, target: string, exactPresent: boolean) {
  return name === target || (!exactPresent && target.length > 2 && name.length > 2 &&
    (name.includes(target) || target.includes(name)));
}
