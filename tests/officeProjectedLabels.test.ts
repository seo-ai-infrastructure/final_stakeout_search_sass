import test from 'node:test';
import assert from 'node:assert/strict';
import { OrthographicCamera, Vector3 } from 'three';
import { OFFICE_DESK_LABELS, layoutOfficeDeskLabels, officeDeskLabelLeader, officeDeskLabelStatus, projectOfficeDeskAnchor, type OfficeLabelPlacement } from '../apps/nextjs/src/components/office3d/officeProjectedLabels';
import { OFFICE_DESKS } from '../apps/nextjs/src/components/office3d/officeSceneGeometry';
import { OFFICE_DESK_IDS } from '../apps/nextjs/src/components/office3d/officeRoster';
import type { OfficeDeskId, OfficePresentation } from '../apps/nextjs/src/components/office3d/types';

const NOW = Date.parse('2026-12-08T12:00:00Z');
const presentation = (patch: Partial<OfficePresentation> = {}): OfficePresentation => ({
  analystState: 'idle', analystLabel: 'Ready for an assignment', analystDescription: 'Choose an authorized source.', currentOrderId: null,
  currentStepLabel: null, currentClient: null, activeCount: 0, queuedCount: 0, workingCount: 0, readyCount: 0, attentionCount: 0,
  loadedOrderCount: 0, heartbeatAt: new Date(NOW - 1000).toISOString(), workerLabel: 'Worker available', countsAvailable: true, ...patch,
});

test('all seven implemented desks have live labels while their actual states remain separate', () => {
  assert.deepEqual(OFFICE_DESK_LABELS.map(desk => [desk.number, desk.id]), [
    ['01', 'visibility'], ['02', 'gbp'], ['03', 'reporting'], ['04', 'data-science'],
    ['05', 'conversion'], ['06', 'ai-visibility'], ['07', 'maps-onebox'],
  ]);
  assert.ok(OFFICE_DESK_LABELS.every(desk => desk.availability === 'live' && desk.name && desk.shortName));
  const running = officeDeskLabelStatus(presentation({ analystState: 'working', queuedCount: 2, workingCount: 1 }), undefined, NOW);
  assert.equal(running.label, 'Running'); assert.equal(running.count, '2 queued');
  assert.equal(officeDeskLabelStatus(presentation({ analystState: 'queued' }), undefined, NOW).label, 'Queued');
  assert.equal(officeDeskLabelStatus(presentation({ analystState: 'needs_attention' }), undefined, NOW).label, 'Needs attention');
  assert.equal(officeDeskLabelStatus(presentation({ analystState: 'locked' }), undefined, NOW).label, 'Access required');
  assert.equal(officeDeskLabelStatus(presentation({ readyCount: 4 }), undefined, NOW).count, '4 saved');
});

test('attention labels show the actual positive count with a truthful unknown-count fallback', () => {
  assert.equal(officeDeskLabelStatus(presentation({ analystState: 'needs_attention', attentionCount: 1 }), undefined, NOW).label, '1 Needs Attention');
  const multiple = officeDeskLabelStatus(presentation({ analystState: 'needs_attention', attentionCount: 2, readyCount: 3 }), undefined, NOW);
  assert.equal(multiple.label, '2 Need Attention'); assert.equal(multiple.count, null);
  assert.equal(officeDeskLabelStatus(presentation({ analystState: 'needs_attention', attentionCount: Number.NaN }), undefined, NOW).label, 'Needs attention');
  assert.equal(officeDeskLabelStatus(undefined, 'needs_attention', NOW).label, 'Needs attention');
});

test('missing, loading, stale and unsupported presentation never fabricates ready or running', () => {
  assert.equal(officeDeskLabelStatus().label, 'Loading');
  assert.equal(officeDeskLabelStatus(presentation({ countsAvailable: false }), undefined, NOW).label, 'Loading');
  assert.equal(officeDeskLabelStatus(presentation({ countsAvailable: false, queuedCount: 8 }), undefined, NOW).count, null);
  for (const heartbeatAt of [null, 'invalid', new Date(NOW - 90_000).toISOString(), new Date(NOW + 90_000).toISOString()]) {
    assert.equal(officeDeskLabelStatus(presentation({ heartbeatAt }), undefined, NOW).label, 'Offline');
    assert.equal(officeDeskLabelStatus(presentation({ heartbeatAt, analystState: 'working' }), undefined, NOW).label, 'Offline');
  }
  assert.equal(officeDeskLabelStatus(presentation({ analystState: 'offline', analystLabel: 'Connecting specialist' }), undefined, NOW).label, 'Connecting');
  assert.equal(officeDeskLabelStatus(undefined, 'queued', NOW).label, 'Queued');
});

test('projection follows camera pan, zoom and viewport resize using the same world anchor', () => {
  const camera = new OrthographicCamera(-5, 5, 4, -4, .1, 100);
  camera.position.set(0, 0, 10); camera.lookAt(0, 0, 0); camera.updateMatrixWorld();
  const point = new Vector3(2, 1, 0);
  const original = projectOfficeDeskAnchor('visibility', point, camera, 800, 600);
  assert.equal(original.x, 560); assert.equal(original.y, 225);
  camera.zoom = 1.5; camera.updateProjectionMatrix();
  const zoomed = projectOfficeDeskAnchor('visibility', point, camera, 800, 600);
  assert.ok(zoomed.x > original.x); assert.ok(zoomed.y < original.y);
  camera.position.x = 1; camera.lookAt(1, 0, 0); camera.updateMatrixWorld();
  const panned = projectOfficeDeskAnchor('visibility', point, camera, 800, 600);
  assert.ok(panned.x < zoomed.x);
  const resized = projectOfficeDeskAnchor('visibility', point, camera, 400, 300);
  assert.equal(resized.x, panned.x / 2); assert.equal(resized.y, panned.y / 2);
  assert.deepEqual(point.toArray(), [2, 1, 0], 'projection does not mutate the shared geometry anchor');
});

const fits = (labels: OfficeLabelPlacement[], width: number, height: number) => {
  for (const label of labels) {
    assert.equal(label.visible, true, label.id + ' remains accessible');
    assert.ok(label.left >= 11.99 && label.left + label.width <= width - 11.99);
    assert.ok(label.top >= 64 && label.top + label.height <= height - 28);
  }
  for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) {
    const a = labels[i], b = labels[j];
    assert.ok(a.left + a.width + 7.9 <= b.left || b.left + b.width + 7.9 <= a.left || a.top + a.height + 7.9 <= b.top || b.top + b.height + 7.9 <= a.top, `${a.id}/${b.id} do not overlap`);
  }
};

test('all labels stay inside desktop and portrait stages when anchors collide or move offscreen', () => {
  for (const [width, height] of [[900, 520], [610, 480], [590, 480], [480, 440], [390, 350], [288, 350], [287.875, 350]]) {
    const size = width <= 600 ? { width: Math.min(174, (width - 32) / 2), height: 56 } : { width: 176, height: 92 };
    const sizes = Object.fromEntries(OFFICE_DESK_LABELS.map(desk => [desk.id, size]));
    for (const selected of [null, ...OFFICE_DESK_IDS]) {
      fits(layoutOfficeDeskLabels(OFFICE_DESK_LABELS.map(desk => ({ id: desk.id, x: width / 2, y: height / 2, depth: 0 })), sizes, { width, height }, selected), width, height);
      fits(layoutOfficeDeskLabels(OFFICE_DESK_LABELS.map((desk, i) => ({ id: desk.id, x: i === 0 ? -100 : i === 1 ? width + 100 : width / 2, y: i * height, depth: 0 })), sizes, { width, height }, selected), width, height);
    }
  }
});

test('all desk labels follow the actual hero and focused camera configurations', () => {
  const centers = Object.fromEntries(Object.entries(OFFICE_DESKS).map(([id, desk]) => [id, [desk.position[0], 2.25, desk.position[2]]])) as Record<OfficeDeskId, [number, number, number]>;
  for (const [width, height] of [[900, 520], [590, 480], [288, 350]]) for (const selected of [null, ...OFFICE_DESK_IDS]) {
    const aspect = width / height, viewHeight = Math.max(11.65, 17.8 / aspect);
    const camera = new OrthographicCamera(-viewHeight * aspect / 2, viewHeight * aspect / 2, viewHeight / 2, -viewHeight / 2, .1, 120);
    const target = selected ? new Vector3(centers[selected][0], .95, centers[selected][2]) : new Vector3(-.2, 1.45, -.2);
    camera.position.copy(target).add(new Vector3(12.3, 9.5, 16)); camera.lookAt(target); camera.zoom = selected ? 1.52 : 1.15;
    camera.updateProjectionMatrix(); camera.updateMatrixWorld();
    const anchors = OFFICE_DESK_LABELS.map(desk => projectOfficeDeskAnchor(desk.id, new Vector3(...centers[desk.id]), camera, width, height));
    const sizes = Object.fromEntries(OFFICE_DESK_LABELS.map(desk => [desk.id, width <= 600 ? { width: Math.min(174, (width - 32) / 2), height: 56 } : { width: 176, height: desk.id === 'conversion' ? 92 : 76 }]));
    fits(layoutOfficeDeskLabels(anchors, sizes, { width, height }, selected), width, height);
  }
});

test('desktop overview keeps all seven people clear of full role and status cards', () => {
  // Projected rectangles from the seven-person overview at an 878 × 488 stage.
  // This reproduces the real occlusion case: avoiding other cards alone hid rear colleagues.
  const positions = [[185.60,224.50],[358.03,260.25],[530.47,296.00],[337.10,147.30],[501.89,180.55],[674.33,216.30],[359.77,96.50]];
  const people = [[142.13,236.50,64.17,104.38],[314.56,272.24,64.17,104.39],[486.99,308.01,64.17,104.38],
    [330.01,165.93,55.05,111.23],[458.42,192.55,64.17,104.38],[667.23,234.94,55.05,111.23],[326.14,92.55,52.19,109.89]];
  const obstacles = people.map(([left,top,width,height]) => ({left,top,width,height}));
  const anchors = OFFICE_DESK_LABELS.map((desk,index) => ({id:desk.id,x:positions[index][0],y:positions[index][1],depth:0}));
  const sizes = Object.fromEntries(OFFICE_DESK_LABELS.map(desk => [desk.id,{width:176,height:desk.id==='conversion'?92:76}]));
  const labels = layoutOfficeDeskLabels(anchors,sizes,{width:878,height:488,obstacles});
  fits(labels,878,488);
  for(const label of labels)for(const person of obstacles){
    assert.ok(label.left+label.width<=person.left||person.left+person.width<=label.left||label.top+label.height<=person.top||person.top+person.height<=label.top,
      `${label.id} leaves each colleague visible`);
  }
});

test('clipped depth and impossible tiny surfaces hide labels instead of overlap or offscreen controls', () => {
  const anchors = [{ id: 'visibility' as const, x: 20, y: 20, depth: 2 }, { id: 'gbp' as const, x: 40, y: 40, depth: 0 }];
  assert.ok(layoutOfficeDeskLabels(anchors, {}, { width: 100, height: 100 }).every(label => !label.visible));
  assert.equal(layoutOfficeDeskLabels(anchors, {}, { width: 800, height: 500 })[0].visible, false);
});

test('leader lines end on a card edge and hide when their anchor is inside the card', () => {
  const p: OfficeLabelPlacement = { id: 'visibility', x: 150, y: 240, depth: 0, anchorX: 150, anchorY: 240, left: 100, top: 100, width: 188, height: 76, visible: true };
  assert.deepEqual(officeDeskLabelLeader(p), { fromX: 150, fromY: 176, toX: 150, toY: 240, visible: true });
  assert.equal(officeDeskLabelLeader({ ...p, anchorY: 140 }).visible, false);
});
