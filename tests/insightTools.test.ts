import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TOOLS } from '../packages/core/agentTools';
import { INSIGHT_TOOLS, INSIGHT_WRITES, isInsightTool } from '../apps/nextjs/src/lib/insightTools';

test('insight tools: names are new, described, and only find_prospects can spend', () => {
  const taken = new Set(TOOLS.map((t) => t.name));
  for (const t of INSIGHT_TOOLS) {
    assert.ok(!taken.has(t.name), t.name + ' collides with a core tool');
    assert.ok(t.description.length > 80);
    assert.equal((t.inputSchema as { type: string }).type, 'object');
    assert.ok(isInsightTool(t.name));
  }
  assert.deepEqual(INSIGHT_TOOLS.map((t) => t.name), ['explain_scan_point', 'draft_client_report', 'find_prospects']);
  assert.deepEqual([...INSIGHT_WRITES], ['find_prospects']);
  assert.ok(!isInsightTool('get_scan'));
});
