import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import {
  canCleanFinalXmlCapture, FINAL_XML_NAME, FINAL_XML_VERSION, isFinalXmlCaptureComplete, TURN_IDS,
} from '../packages/core/conversationCapture';
import {
  createConversationCollector, type ConversationProgress,
} from '../apps/worker/src/conversationCollector';

const exec = promisify(execFile);
const prompts = ['Which shops are open?', 'Who offers delivery?', 'What does it cost?', 'How do I book?'];
const attemptId = 'a1b2c3d4e5f6a7b8a9b0c1d2';
const remoteBase = '/sdcard/stakeout/' + attemptId + '_conversation';
const runName = 'run_100_123';
const at = (seconds: number) => '2026-12-09T12:00:' + String(seconds).padStart(2, '0') + 'Z';

function reply(prompt: string, body: string) {
  const androidNode = (text: string, cls = 'android.widget.TextView') =>
    '<node package="com.google.android.googlequicksearchbox" class="' + cls + '" text="' + text + '"/>';
  return androidNode('AI Mode reply for ' + prompt) + androidNode(body) +
    androidNode('More options for response: ' + prompt, 'android.widget.Button');
}

type Options = {
  retained?: string[];
  finalPlaceholder?: boolean;
  checkpoints?: number[];
  lateCheckpoint?: number;
  xmlSecond?: number;
  recorder?: string;
  videoName?: string;
  terminal?: 'FINAL_XML_SAVED' | 'PARTIAL';
  unavailableReceipt?: string;
  wrongPrompt?: number;
  skipSubmission?: number;
};

async function runCollector(options: Options = {}) {
  const base = await mkdtemp(join(tmpdir(), 'conversation-final-test-'));
  const run = join(base, runName);
  const prefix = 'scans/scan/conversation/pin/' + attemptId;
  const stored = new Map<string, Buffer | string>();
  let lastSnapshot: ConversationProgress | null = null;
  const localPath = (remote: string) => remote.replaceAll(remoteBase, base);
  try {
    const collector = createConversationCollector({
      userId: 'owner', scanId: 'scan', pinId: 'pin', attemptId, version: FINAL_XML_VERSION,
      location: { lat: 28, lng: -82, stateCode: 'FL', city: 'Test' }, prompts,
      probeVideo: false,
      async assertOwned() {},
      async shell(command) { return (await exec('sh', ['-c', localPath(command)])).stdout; },
      async pull(remote, local) { await copyFile(localPath(remote), local); },
      async put(key, data) {
        if (key === prefix + '/artifacts/' + options.unavailableReceipt) throw new Error('Upload unavailable');
        stored.set(key, data);
      },
      async progress(snapshot) { lastSnapshot = snapshot; },
    });
    await collector.prepare();
    await mkdir(run);
    await writeFile(join(base, 'current.txt'), remoteBase + '/' + runName + '\n');
    await writeFile(join(run, 'session.meta'), [
      'pin_id=' + attemptId, 'schema=stakeout.conversation.raw.v2', 'surface=GOOGLE_APP',
      'template_version=' + FINAL_XML_VERSION, 'video_mode=worker',
    ].join('\n') + '\n');

    async function file(name: string, bytes: Buffer | string, sec: number) {
      const data = Buffer.from(bytes);
      const digest = createHash('sha256').update(data).digest('hex');
      await writeFile(join(run, name), data);
      await writeFile(join(run, name + '.ready'), [at(sec), digest, data.length, name].join('\t') + '\n');
    }
    for (const [index, turn] of TURN_IDS.entries()) {
      const second = 2 + index * 5;
      if (index !== options.skipSubmission) {
        const phase = index === 0 ? 'initial_keyword_submitted' : 'followup_submitted';
        await writeFile(join(run, turn + '.submitted'), at(second) + '\t' + phase + '\n');
      }
      await file(turn + '.prompt.txt', index === options.wrongPrompt ? 'Different prompt' : prompts[index], second);
      if (options.checkpoints?.includes(index)) {
        const seen = index === options.lateCheckpoint ? second + 6 : second + 1;
        await writeFile(join(run, turn + '.observed'), at(seen) + '\tREPLY_VISIBLE\n');
      }
    }
    const replies = (options.retained ?? prompts).map(prompt =>
      reply(prompt, options.finalPlaceholder && prompt === prompts[3] ? 'Thinking…' : 'A shop offers this service.'));
    const xml = '<hierarchy>' + replies.join('') + '</hierarchy>';
    await file(FINAL_XML_NAME, xml, options.xmlSecond ?? 25);
    await file(options.videoName ?? 'video_001.mp4', Buffer.from('0000ftypisom'), 26);
    for (const marker of ['session_terminal', 'conversation.done']) {
      await writeFile(join(run, marker), at(28) + '\t' + (options.terminal ?? 'FINAL_XML_SAVED') + '\n');
    }
    await writeFile(join(run, 'recording_terminal'), at(29) + '\t' + (options.recorder ?? 'STOPPED\t1\t0') + '\n');
    const deadline = Date.now() + 120_000;
    await collector.poll(deadline);
    const final = await collector.finish(deadline);
    assert.deepEqual(final, lastSnapshot);
    assert.deepEqual(JSON.parse(String(stored.get(prefix + '/progress.json'))), final);
    return { final, stored, prefix };
  } finally {
    await rm(base, { recursive: true, force: true });
  }
}

test('collector matches four retained reply headings to confirmed submissions in one final XML', async () => {
  const { final, stored, prefix } = await runCollector();
  assert.deepEqual(final.errors, []);
  assert.equal(isFinalXmlCaptureComplete(final), true);
  assert.equal(canCleanFinalXmlCapture(final), true);
  assert.deepEqual(final.finalXmlMatchedTurns, TURN_IDS);
  assert.deepEqual(final.turns.map(turn => [turn.state, turn.terminalAt]), TURN_IDS.map(() => ['REPLY_ARCHIVED', null]));
  assert.deepEqual(final.artifacts.filter(file => file.contentType === 'application/xml').map(file => file.name), [FINAL_XML_NAME]);
  assert.ok(stored.has(prefix + '/artifacts/' + FINAL_XML_NAME));
});

test('collector can prove the first three replies by checkpoint when only T4 is in the final hierarchy', async () => {
  const { final } = await runCollector({ checkpoints: [0, 1, 2], retained: [prompts[3]] });
  assert.equal(isFinalXmlCaptureComplete(final), true);
  assert.deepEqual(final.turns.map(turn => turn.state), ['REPLY_OBSERVED', 'REPLY_OBSERVED', 'REPLY_OBSERVED', 'REPLY_ARCHIVED']);
  assert.equal(final.turns.every(turn => turn.candidateReview === null), true);
});

test('missing context, wrong or ambiguous T4, a mismatched submitted prompt, or missing submit stays incomplete', async () => {
  for (const options of [
    { retained: [prompts[3]] },
    { checkpoints: [0, 1, 2, 3], retained: ['An earlier question'] },
    { checkpoints: [0, 1, 2, 3], retained: [prompts[3], prompts[3]] },
    { wrongPrompt: 1 },
    { xmlSecond: 10 },
    { finalPlaceholder: true },
    { checkpoints: [0, 1, 2], retained: [prompts[3]], lateCheckpoint: 1 },
    { skipSubmission: 2 },
  ]) {
    const { final } = await runCollector(options);
    assert.equal(isFinalXmlCaptureComplete(final), false, JSON.stringify(options));
  }
});

test('failed XML upload or unaccounted recording prevents device cleanup', async () => {
  for (const options of [
    { unavailableReceipt: FINAL_XML_NAME },
    { recorder: 'RECORDER_ERROR\t1\t1' },
    { recorder: 'STOPPED\t2\t0' },
    { videoName: 'video_002.mp4' },
  ]) {
    const { final } = await runCollector(options);
    assert.equal(canCleanFinalXmlCapture(final), false, JSON.stringify(options));
    assert.equal(isFinalXmlCaptureComplete(final), false, JSON.stringify(options));
  }
});

test('partial session with all available artifacts stored is eligible for cleanup and remains incomplete', async () => {
  const { final, stored, prefix } = await runCollector({ terminal: 'PARTIAL', retained: [prompts[1]] });
  assert.equal(canCleanFinalXmlCapture(final), true);
  assert.equal(isFinalXmlCaptureComplete(final), false);
  assert.ok(stored.has(prefix + '/artifacts/' + FINAL_XML_NAME));
  assert.deepEqual(final.finalXmlMatchedTurns, ['t02']);
});
