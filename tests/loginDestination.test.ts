import test from 'node:test';
import assert from 'node:assert/strict';
import { loginDestination } from '../apps/nextjs/src/lib/loginDestination';

test('login returns to supported account, research, learning, and service destinations', () => {
  for (const next of [
    '/scans', '/scans/scan_123?view=grid#recording', '/new-scan?buy=welcome', '/new-scan?buy=closer',
    '/admin/devices', '/profiles', '/webinars/green-grids-dead-phones#lessons', '/dead-webinar',
    '/prospects', '/prospects?status=contacted', '/services', '/services/apple-maps', '/learn',
    '/learn?lesson=first', '/intelligence', '/intelligence/aio-position-zero#sources',
  ]) assert.equal(loginDestination(next), next, next);
});

test('login preserves OAuth approval details and query values without treating them as destinations', () => {
  const next = '/oauth/authorize?client_id=https%3A%2F%2Fclient.example%2Fmetadata&redirect_uri=https%3A%2F%2Fclient.example%2Fcallback&scope=mcp%20offline_access&state=abc';
  assert.equal(loginDestination(next), next);
  assert.equal(loginDestination('/services?q=AI%20search#offers'), '/services?q=AI%20search#offers');
});

test('server and browser next parameters have the same unambiguous meaning', () => {
  assert.equal(loginDestination('/prospects'), '/prospects');
  assert.equal(loginDestination(['/prospects']), '/prospects');
  assert.equal(loginDestination(new URLSearchParams('next=%2Fprospects').getAll('next')), '/prospects');
  for (const next of [undefined, null, '', [], ['/prospects', '/services'], ['/prospects', '/prospects'], 12, {}, [12]]) {
    assert.equal(loginDestination(next), '/scans');
  }
});

test('login cannot redirect to external, protocol-relative, executable, or unsupported destinations', () => {
  for (const next of [
    'https://evil.example/prospects', 'https://www.stakeoutsearch.com/prospects', '//evil.example',
    '///evil.example', '/\\evil.example', '\\evil.example', 'javascript:alert(1)', 'data:text/html,hi',
    'prospects', '../prospects', '/login', '/login?mode=register', '/api/auth/logout', '/unknown',
    '/prospectss', '/services-elsewhere', '/oauth/authorize-elsewhere', '/intelligence.example',
    '/prospects\\..\\..\\evil.example', '/prospects\n', '/prospects\r\nLocation:https://evil.example',
    '/prospects\t', ' /prospects', '/prospects ',
  ]) assert.equal(loginDestination(next), '/scans', JSON.stringify(next));
});

test('encoded separators, malformed escapes, and traversal cannot evade the route allowlist', () => {
  for (const next of [
    '/scans/../services', '/scans/./latest', '/scans/%2e%2e/services', '/scans/.%2E/services',
    '/scans/%2E./services', '/scans/%2f%2fevil.example', '/scans/%5cevil.example',
    '/services%2Felsewhere', '/scans/%00', '/scans/%0a', '/scans/%20', '/scans/%',
  ]) assert.equal(loginDestination(next), '/scans', next);
});

test('members return to their Conversation Loop launcher or private scan after login', () => {
  for (const path of [
    '/new-scan?surface=mobile_conversation', '/new-scan?surface=mobile_conversation#lab-conversation-history',
    '/intelligence-lab/ai-conversations', '/intelligence-lab/ai-conversations/scan-1',
  ]) {
    assert.equal(loginDestination(path), path);
  }
});

test('private Chrome sign-in returns to the index or the selected studio only', () => {
  for (const path of ['/private/chrome-reports', '/scans/fixture/report-v2/studio']) {
    assert.equal(loginDestination(path), path);
    assert.equal(loginDestination(new URLSearchParams({next:path}).getAll('next')), path);
  }
  for (const path of ['/private', '/private/other', '/private/chrome-reports/other']) {
    assert.equal(loginDestination(path), '/scans');
  }
});
