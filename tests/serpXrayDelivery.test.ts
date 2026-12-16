import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createXrayToken, verifyXrayToken, validXrayEmail, xrayLinkOnly, readXrayZip, xrayEmail, XRAY_FILENAME } from '../apps/nextjs/src/lib/serpXrayDelivery';

test('SERP X-Ray email addresses and Gmail-safe delivery', () => {
  assert.equal(validXrayEmail('hello+seo@example.com'), true);
  assert.equal(validXrayEmail('hello@example'), false);
  assert.equal(validXrayEmail('hello@example.com\nBcc: spam@example.com'), false);
  assert.equal(xrayLinkOnly('someone@gmail.com'), true);
  assert.equal(xrayLinkOnly('someone@googlemail.com'), true);
  assert.equal(xrayLinkOnly('someone@agency.com'), false);
  assert.equal(xrayLinkOnly('someone@agency.com', true), true);
});
test('SERP X-Ray signed link rejects tampering and expires', () => {
  const now = 1797433000, secret = 'test-secret-12345678901234567890';
  const token = createXrayToken(secret, now);
  assert.equal(verifyXrayToken(token, secret, now), true);
  assert.equal(verifyXrayToken(token, 'incorrect-secret', now), false);
  assert.equal(verifyXrayToken(token.slice(0,-1) + (token.endsWith('A') ? 'B':'A'), secret, now), false);
  assert.equal(verifyXrayToken(token, secret, now + 7 * 86400), false);
  assert.equal(verifyXrayToken('', secret, now), false);
});
test('SERP X-Ray ships the exact supplied archive and both email modes include the download link', async () => {
  const zip = await readXrayZip();
  assert.equal(XRAY_FILENAME, 'stakeout-serp-xray-v1.5.1.zip');
  assert.equal(createHash('sha256').update(zip).digest('hex'), '122bc72d993859f69a71d2484f874f3e6ce80d0f21534b813c1b1146b765959e');
  for (const attach of [true,false]) {
    const email = xrayEmail('https://www.stakeoutsearch.com/api/serp-xray/download?token=example', attach);
    assert.match(email.text, /chrome:\/\/extensions/);
    assert.match(email.html, /Download ZIP/);
    assert.match(email.text, /token=example/);
    assert.equal(email.text.includes('ZIP file is attached'), attach);
  }
});
