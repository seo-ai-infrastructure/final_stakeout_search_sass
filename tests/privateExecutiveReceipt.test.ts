import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { parseExecutiveReceipt } from '../apps/nextjs/src/lib/private-reports/executiveReceipt';

// A valid transparent 1px PNG with an explicit synthetic-fixture metadata chunk.
const imageBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAATHRFWHRmaXh0dXJlAFN5bnRoZXRpYyByZWNlaXB0IHBhcnNlciB0ZXN0LiBUaGlzIGlzIG5vdCBjYXB0dXJlZCBzZWFyY2ggZXZpZGVuY2UuZuN+8QAAAA1JREFUeJxjYGBgYAAAAAUAAaX2RUAAAAAASUVORK5CYII=';
const sourceKey = 'scans/test-scan/pins/test-pin/source.mp4';
const digest = (base64: string) => createHash('sha256').update(Buffer.from(base64, 'base64')).digest('hex');
function receipt(overrides: Record<string, unknown> = {}) {
  return JSON.stringify({
    version: 1, scanId: 'test-scan', pinId: 'test-pin', sourceVideoKey: sourceKey,
    imageBase64, imageSha256: digest(imageBase64), frameSeconds: 65.9,
    ...overrides,
  });
}
const parse = (raw: string, video = sourceKey) => parseExecutiveReceipt(raw, 'test-scan', 'test-pin', video);

test('a matching receipt retains its verified image and source-relative frame label', () => {
  assert.deepEqual(parse(receipt()), {
    imageDataUrl: `data:image/png;base64,${imageBase64}`,
    captureLabel: 'Original video frame · 01:05 · cropped',
  });
  assert.deepEqual(parse(receipt(), `https://storage.example.test/${sourceKey}?signature=synthetic`), parse(receipt()));
});

test('a receipt cannot cross its scan, pin, or current recording boundary', () => {
  for (const overrides of [
    { scanId: 'another-scan' },
    { pinId: 'another-pin' },
    { sourceVideoKey: 'scans/test-scan/pins/another-pin/source.mp4' },
    { version: 2 },
  ]) assert.equal(parse(receipt(overrides)), null);
  assert.equal(parse(receipt(), 'scans/test-scan/pins/test-pin/replaced.mp4'), null);
  assert.equal(parse(receipt({ sourceVideoKey: 'scans/another-scan/source.mp4' }), 'scans/another-scan/source.mp4'), null);
  assert.equal(parseExecutiveReceipt(receipt(), 'another-scan', 'test-pin', sourceKey), null);
  assert.equal(parseExecutiveReceipt(receipt(), 'test-scan', 'another-pin', sourceKey), null);
});

test('corrupted data and executable image formats cannot become embedded receipts', () => {
  assert.equal(parse(receipt({ imageSha256: '0'.repeat(64) })), null);
  assert.equal(parse(receipt({ imageBase64: 'not valid base64!' })), null);
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><text>Synthetic untrusted image format</text></svg>').toString('base64');
  assert.equal(parse(receipt({ imageBase64: svg, imageSha256: digest(svg) })), null);
  assert.equal(parse('{malformed'), null);
  assert.equal(parse(receipt(), 'https://storage.example.test/%ZZ'), null);
});

test('receipt size limits fail closed before embedding a large payload', () => {
  assert.equal(parse(' '.repeat(800_001)), null);
  const bytes = Buffer.alloc(500_001);
  Buffer.from(imageBase64, 'base64').copy(bytes);
  const oversized = bytes.toString('base64');
  assert.equal(parse(receipt({ imageBase64: oversized, imageSha256: digest(oversized) })), null);
});

test('invalid timestamps cannot claim a plausible original video frame', () => {
  for (const frameSeconds of [-1, 7201, Number.NaN, Number.POSITIVE_INFINITY, '65', null]) {
    assert.equal(parse(receipt({ frameSeconds })), null);
  }
});
