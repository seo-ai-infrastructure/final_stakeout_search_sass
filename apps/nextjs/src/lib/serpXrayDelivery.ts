import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export const XRAY_VERSION = '1.5.1';
export const XRAY_FILENAME = 'stakeout-serp-xray-v1.5.1.zip';
const LINK_LIFETIME = 7 * 86400;

export const validXrayEmail = (email: string) =>
  email.length <= 254 && /^[^\s@<>\x00-\x1f]+@[^\s@<>\x00-\x1f]+\.[^\s@<>\x00-\x1f]+$/.test(email);
export const xrayLinkOnly = (email: string, requested = false) =>
  requested || /@(gmail|googlemail)\.com$/i.test(email);

function sign(payload: string, secret: string) {
  return createHmac('sha256', secret).update('stakeout-serp-xray-v1:' + payload).digest('base64url');
}
export function createXrayToken(secret: string, now = Math.floor(Date.now() / 1000)) {
  const payload = (now + LINK_LIFETIME) + '.' + randomBytes(18).toString('base64url');
  return payload + '.' + sign(payload, secret);
}
export function verifyXrayToken(token: string, secret: string, now = Math.floor(Date.now() / 1000)) {
  if (!/^\d{10}\.[A-Za-z0-9_-]{24}\.[A-Za-z0-9_-]{43}$/.test(token)) return false;
  const [expiry, nonce, signature] = token.split('.');
  if (Number(expiry) <= now || Number(expiry) > now + LINK_LIFETIME) return false;
  return timingSafeEqual(Buffer.from(signature), Buffer.from(sign(expiry + '.' + nonce, secret)));
}
export function xraySecret() {
  const secret = process.env.AUTH_SECRET;
  if (!secret || secret.length < 32) throw new Error('XRAY_DOWNLOAD_NOT_CONFIGURED');
  return secret;
}
export async function readXrayZip() {
  for (const directory of ['src/lib/serp-xray-assets', 'apps/nextjs/src/lib/serp-xray-assets']) {
    try { return await readFile(path.join(process.cwd(), directory, XRAY_FILENAME)); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
  }
  throw new Error('XRAY_ZIP_UNAVAILABLE');
}

export function xrayEmail(link: string, attach: boolean) {
  const subject = 'Your Stakeout SERP X-Ray Chrome extension is here';
  const intro = attach ? 'Your ZIP file is attached. You can also download the same file below.' : 'Your ZIP file is ready. Use the download button below to retrieve it.';
  const steps = [
    'Download and unzip the file on your desktop computer.',
    'Open chrome://extensions in Google Chrome.',
    'Turn on Developer mode, choose Load unpacked, and select the extracted stakeout-serp-xray folder (the folder containing manifest.json).',
    'Pin SERP X-Ray, then reload a Google search tab.',
  ];
  const text = ['Stakeout Search | SERP X-Ray v' + XRAY_VERSION, intro, 'Download ZIP (available for 7 days): ' + link, ...steps.map((s, i) => (i + 1) + '. ' + s), 'If you did not request this extension, you can ignore this email.'].join('\n\n');
  const html = '<!doctype html><html lang="en"><body style="margin:0;background:#0c1016;color:#f8fafc;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" style="max-width:560px;background:#141a23;border:1px solid #303945;border-radius:16px" cellspacing="0" cellpadding="0"><tr><td style="padding:32px"><p style="font-size:13px;font-weight:bold;color:#ff874d;letter-spacing:1px;margin:0">STAKEOUT SEARCH · SERP X-RAY</p><h1 style="font-size:32px;line-height:1.15;margin:20px 0 10px;color:#fff">Your X-Ray is ready.</h1><p style="font-size:16px;line-height:1.6;color:#c5cedb">' + intro + '</p><p style="margin:24px 0"><a href="' + link + '" style="display:inline-block;background:#ff6a28;color:#140a05;padding:15px 23px;border-radius:8px;text-decoration:none;font-weight:bold">Download ZIP · v' + XRAY_VERSION + '</a></p><p style="font-size:13px;color:#a8b3c1">Download link available for 7 days.</p><h2 style="font-size:19px;margin:30px 0 10px;color:#fff">Install in Chrome</h2><ol style="padding-left:22px;line-height:1.7;color:#c5cedb">' + steps.map(s => '<li style="margin-bottom:8px">' + s + '</li>').join('') + '</ol><p style="font-size:13px;color:#a8b3c1;border-top:1px solid #303945;padding-top:20px">If you did not request this extension, simply ignore this message. <a href="https://www.stakeoutsearch.com/serp-xray" style="color:#ff874d">Installation help</a></p></td></tr></table></td></tr></table></body></html>';
  return { subject, text, html };
}
