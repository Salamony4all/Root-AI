import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  convertLength, parseLength, rotatePoint, point, box, boxesOverlap,
  overlapArea, isClippedBy, evalEasing, frameAtTime, timeAtFrame,
  durationFrames, cmp,
} from './craftGeom';
import {
  createJournal, journalBegin, journalPreview, journalCommit,
  journalRollback, journalUndo, journalRedo, journalHistory, diffSummary,
} from './craftJournal';
import {
  executeCraftArtCommand, createCraftArtState, parseVisualSpec,
  evaluateLayerAt, CraftArtHalt,
} from './craftArt';

// Authored smoke tests (labelled smoke, NOT blind/sealed validation).

test('smoke: geom exact unit conversion, rotation, overlap, easing, timeline', () => {
  assert.equal(convertLength('96', 'px', 'mm'), '127/5'); // 25.4mm exact
  assert.equal(convertLength('1', 'in', 'px'), '96');
  assert.equal(convertLength('2.54', 'cm', 'mm'), '127/5');
  assert.equal(convertLength('1', 'm', 'mm'), '1000');
  assert.deepEqual(parseLength('١٠سم'), { value: '10', unit: 'cm' });
  // exact rotation with rational cos/sin (3-4-5 triangle)
  assert.deepEqual(rotatePoint(point(5, 0), point(0, 0), '3/5', '4/5'), { x: '3', y: '4' });
  assert.ok(boxesOverlap(box(0, 0, 10, 10), box(5, 5, 10, 10)));
  assert.equal(overlapArea(box(0, 0, 10, 10), box(5, 5, 10, 10)), '25');
  assert.ok(isClippedBy(box(90, 0, 20, 10), box(0, 0, 100, 100)));
  assert.equal(evalEasing('linear', '1/3'), '1/3');
  assert.equal(evalEasing('steps(4,end)', '1/2'), '1/2');
  const bez = evalEasing('cubic-bezier(0.42,0,0.58,1)', '1/2');
  assert.ok(cmp(bez, '49/100') > 0 && cmp(bez, '51/100') < 0, `bezier midpoint ${bez}`);
  const spring = evalEasing('spring(100,10,1)', '1');
  assert.ok(cmp(spring, '1/2') > 0 && cmp(spring, '3/2') < 0, `spring ${spring}`);
  assert.equal(frameAtTime('1/2', '30'), 15n);
  assert.equal(timeAtFrame(15n, '30'), '1/2');
  assert.equal(durationFrames('2', '30000/1001'), 60n);
});

test('smoke: journal preview auto-rollback, commit, undo/redo, structural sharing', () => {
  const nested = { count: 1 };
  const initial = { nested, title: 'a' };
  let j = createJournal(initial);
  // invariant failure -> auto-rollback, present untouched
  const bad = journalPreview(journalBegin(j, 'bad'), { nested, title: '' },
    (c) => (c.title ? { ok: true } : { ok: false, errors: ['title empty'] }));
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.errors, ['title empty']);
  assert.equal(bad.journal.present, initial);
  assert.equal(bad.journal.pending, null);
  // rollback discards a good preview too
  const previewed = journalPreview(journalBegin(j, 'x'), { nested, title: 'b' });
  assert.ok(previewed.ok);
  assert.equal(journalRollback(previewed.journal).present, initial);
  // commit shares unchanged sub-objects by reference; snapshot is frozen
  j = journalCommit(j, { nested, title: 'b' }, undefined, 'rename');
  assert.equal(j.past[0].after.nested, nested);
  assert.equal(j.past[0].before, initial);
  assert.throws(() => { (j.present as { title: string }).title = 'mutate'; }, TypeError);
  assert.match(j.past[0].diff.text, /title/);
  j = journalUndo(j);
  assert.equal(j.present.title, 'a');
  j = journalRedo(j);
  assert.equal(j.present.title, 'b');
  const history = journalHistory(j);
  assert.equal(history.items.length, 1);
  assert.equal(history.items[0].label, 'rename');
  assert.equal(diffSummary({ a: 1 }, { a: 1, b: 2 }).added, 1);
});

const VISUAL_SPEC = [
  'artboard width=200 height=120 unit=px background=#ffffff',
  'طبقة name=base',
  'rect id=a x=10 y=10 w=50 h=30 fill=#ff0000',
  'دائرة id=b cx=120 cy=50 r=20 fill=#0000ff',
  'نص id=t x=10 y=80 text="مرحبا" fontSize=20 fill=#111111',
].join('; ');

test('smoke: visual EN/AR create, edit, export SVG/PNG/PDF magic', () => {
  let r = executeCraftArtCommand('visual.create', { spec: VISUAL_SPEC });
  assert.equal(r.report.verified, false);
  assert.equal(r.state.visual!.nodes.length, 3);
  assert.equal(r.state.visual!.nodes[0].layer, 'base');
  assert.equal(r.state.visual!.nodes[2].direction, 'rtl');
  // state is JSON-serializable (rationals as strings)
  assert.equal(JSON.parse(JSON.stringify(r.state)).visual.nodes[1].w, '40');

  r = executeCraftArtCommand('visual.edit', { op: 'move', id: 'a', dx: '5', dy: '5' }, r.state);
  assert.equal(r.state.visual!.nodes[0].x, '15');
  r = executeCraftArtCommand('visual.edit', { op: 'set_style', id: 'a', fill: '#00ff00', opacity: '1/2' }, r.state);
  assert.equal(r.state.visual!.nodes[0].fill, '#00ff00');
  r = executeCraftArtCommand('visual.edit',
    { op: 'add_constraint', kind: 'align', nodeIds: ['a', 'b'], edge: 'top' }, r.state);
  assert.equal(r.state.visual!.nodes[1].y, r.state.visual!.nodes[0].y);
  const q = executeCraftArtCommand('visual.edit', { op: 'query_entities', kind: 'circle' }, r.state);
  assert.equal((q.data as unknown[]).length, 1);

  const out = executeCraftArtCommand('visual.export',
    { formats: ['svg', 'png', 'pdf'], name: 'poster' }, r.state);
  assert.deepEqual(out.artifacts.map((a) => a.fileName), ['poster.svg', 'poster.png', 'poster.pdf']);
  const svg = new TextDecoder().decode(out.artifacts[0].bytes);
  assert.match(svg, /<rect id="a"/);
  assert.match(svg, /<circle id="b"/);
  assert.match(svg, /direction="rtl"/);
  assert.match(svg, /مرحبا/);
  assert.deepEqual([...out.artifacts[1].bytes.subarray(0, 8)],
    [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const pdf = new TextDecoder().decode(out.artifacts[2].bytes);
  assert.ok(pdf.startsWith('%PDF-1.4'));
  assert.match(pdf, /%%EOF/);
  assert.match(pdf, / re f/); // real vector rect op

  // undo/redo through dispatch journal
  const undone = executeCraftArtCommand('craft.undo', {}, r.state);
  assert.notEqual(undone.state.visual!.nodes[1].y, r.state.visual!.nodes[1].y);
  const redone = executeCraftArtCommand('craft.redo', {}, undone.state);
  assert.deepEqual(redone.state.visual, r.state.visual);
  const history = executeCraftArtCommand('craft.history', {}, r.state);
  assert.ok((history.data as { items: unknown[] }).items.length >= 3);
});

test('smoke: empty spec halts; overlap invariant halts under strict, reports otherwise', () => {
  assert.throws(() => parseVisualSpec(''), CraftArtHalt);
  assert.throws(() => executeCraftArtCommand('visual.create', { spec: '  ' }), CraftArtHalt);
  const overlapping = 'artboard width=100 height=100; rect id=a x=0 y=0 w=60 h=60 fill=#ff0000; rect id=b x=30 y=30 w=60 h=60 fill=#0000ff';
  const relaxed = executeCraftArtCommand('visual.create', { spec: overlapping });
  assert.equal(relaxed.report.overlaps.length, 1);
  assert.equal(relaxed.report.overlaps[0].area, '900');
  const before = createCraftArtState();
  assert.throws(
    () => executeCraftArtCommand('visual.create', { spec: overlapping, strict: true }, before),
    /overlap forbidden/);
  assert.equal(before.visual, null); // rolled back, untouched
});

const MOTION_SPEC = [
  'حركة fps=10 duration=2 width=200 height=100 background=#ffffff',
  'rect id=box x=0 y=10 w=20 h=20 fill=#ff0000 start=0 duration=2',
  'keyframe layer=box time=0 x=0 opacity=0 easing=linear',
  'keyframe layer=box time=2 x=100 opacity=1 fill=#0000ff',
].join('; ');

test('smoke: motion create/edit/export animated SVG, Lottie, APNG chunks', () => {
  let r = executeCraftArtCommand('motion.create', { spec: MOTION_SPEC });
  const mid = evaluateLayerAt(r.state.motion!.layers[0], '1');
  assert.equal(mid.x, '50'); // exact linear interpolation
  assert.equal(mid.opacity, '1/2');
  r = executeCraftArtCommand('motion.edit', { op: 'set_easing', layerId: 'box', easing: 'ease-in-out' }, r.state);
  assert.match(r.state.motion!.layers[0].keyframes[0].easing, /cubic-bezier/);
  r = executeCraftArtCommand('motion.edit', { op: 'split_clip', layerId: 'box', at: '1', newId: 'box2' }, r.state);
  assert.equal(r.state.motion!.layers.length, 2);
  assert.equal(r.state.motion!.layers[1].clip.start, '1');
  r = executeCraftArtCommand('motion.edit', { op: 'trim_clip', layerId: 'box2', duration: '1/2' }, r.state);
  assert.equal(r.state.motion!.layers[1].clip.duration, '1/2');

  const out = executeCraftArtCommand('motion.export',
    { formats: ['svg', 'lottie', 'apng'], name: 'anim' }, r.state);
  const svg = new TextDecoder().decode(out.artifacts[0].bytes);
  assert.match(svg, /<animateTransform/);
  assert.match(svg, /@keyframes clip-box/);
  const lottie = JSON.parse(new TextDecoder().decode(out.artifacts[1].bytes));
  assert.equal(lottie.v, '5.7.4');
  assert.equal(lottie.fr, 10);
  assert.equal(lottie.ip, 0);
  assert.equal(lottie.op, 20);
  assert.equal(lottie.w, 200);
  assert.equal(lottie.layers[0].ks.p.a, 1);
  assert.ok(Array.isArray(lottie.layers[0].shapes));
  const apng = out.artifacts[2].bytes;
  assert.deepEqual([...apng.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunkTypes: string[] = [];
  for (let pos = 8; pos + 12 <= apng.length;) {
    const len = new DataView(apng.buffer, apng.byteOffset + pos).getUint32(0);
    chunkTypes.push(String.fromCharCode(...apng.subarray(pos + 4, pos + 8)));
    pos += 12 + len;
  }
  assert.equal(chunkTypes[0], 'IHDR');
  assert.ok(chunkTypes.includes('acTL'));
  assert.equal(chunkTypes.filter((c) => c === 'fcTL').length, 20);
  assert.equal(chunkTypes.filter((c) => c === 'fdAT').length, 19);
  assert.equal(chunkTypes.filter((c) => c === 'IDAT').length, 1);
  assert.equal(chunkTypes[chunkTypes.length - 1], 'IEND');
});

test('smoke: cad EN/AR create, dimension tolerance, DXF + dimensioned SVG, inspect', () => {
  const spec = [
    'رسم unit=mm width=100 height=80 clearance=1 tolerance=1/2',
    'مستطيل id=plate x=10 y=10 w=50 h=30 layer=base',
    'دائرة id=hole cx=80 cy=25 r=5',
    'dimension entity=plate axis=width value=50 tolerance=1/2',
  ].join('; ');
  let r = executeCraftArtCommand('cad.create', { spec });
  assert.equal(r.report.ok, true);
  const dims = r.report.dimensions as { measured: string; withinTolerance: boolean }[];
  assert.equal(dims[0].measured, '50');
  assert.equal(dims[0].withinTolerance, true);

  const inspect = executeCraftArtCommand('cad.edit', { op: 'inspect_drawing' }, r.state);
  assert.equal((inspect.data as { entityCount: number }).entityCount, 2);

  const out = executeCraftArtCommand('cad.export', { formats: ['dxf', 'svg'], name: 'plate' }, r.state);
  const dxf = new TextDecoder().decode(out.artifacts[0].bytes);
  assert.match(dxf, /\$INSUNITS/);
  assert.match(dxf, /CIRCLE/);
  assert.match(dxf, /LWPOLYLINE/);
  assert.match(dxf, /DIMENSION/);
  assert.match(dxf, /50 \+\/- 0\.5 mm/);
  assert.match(dxf, /EOF/);
  const svg = new TextDecoder().decode(out.artifacts[1].bytes);
  assert.match(svg, /50 ±0\.5 mm \(measured 50\)/);

  // resize beyond tolerance -> invariant halt, state untouched
  assert.throws(
    () => executeCraftArtCommand('cad.edit', { op: 'resize', id: 'plate', w: '60' }, r.state),
    /dimension/);
  assert.equal(r.state.cad!.entities[0].w, '50');
  // clearance violation halts at create
  assert.throws(() => executeCraftArtCommand('cad.create', {
    spec: 'drawing unit=mm width=100 height=100 clearance=10; rect id=a x=0 y=0 w=10 h=10; rect id=b x=15 y=0 w=10 h=10',
  }), /clearance/);
  r = executeCraftArtCommand('cad.edit', { op: 'move', id: 'hole', dx: '5' }, r.state);
  assert.equal(r.state.cad!.entities[1].x, '80');
});
