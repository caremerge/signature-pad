const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');

const SMOOTHED = { displayOnly: true, autoscale: true, drawBezierCurves: true };
const SMOOTHED_VARIABLE = Object.assign({ variableStrokeWidth: true }, SMOOTHED);
const LINEAR = { displayOnly: true, autoscale: false, drawBezierCurves: false };

function recordingContext() {
  const noop = () => {};
  const calls = { lineTo: [], bezierCurveTo: [] };
  return {
    calls,
    beginPath: noop,
    moveTo: noop,
    lineTo: (x, y) => { calls.lineTo.push([x, y]); },
    bezierCurveTo: (...args) => { calls.bezierCurveTo.push(args); },
    stroke: noop,
    closePath: noop,
    clearRect: noop,
    fillRect: noop,
    scale: noop,
    translate: noop
  };
}

function createPad(options) {
  const dom = new JSDOM('<div class="sigPad"><canvas width="700" height="250"></canvas></div>');
  const context = recordingContext();
  dom.window.HTMLCanvasElement.prototype.getContext = () => context;
  global.window = dom.window;
  global.document = dom.window.document;
  global.navigator = dom.window.navigator;
  delete require.cache[require.resolve('jquery')];
  const $ = global.jQuery = require('jquery');
  vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'assets/numeric-1.2.6.min.js'), 'utf8'));
  vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'jquery.signaturepad.js'), 'utf8'));
  return { api: $('.sigPad').signaturePad(options), calls: context.calls };
}

// One continuous stroke: every segment starts where the previous one ended.
function continuousStroke(count, y) {
  const points = [];
  for (let i = 0; i < count; i++) {
    points.push({ mx: i, my: y(i), lx: i + 1, ly: y(i + 1) });
  }
  return points;
}

const zigzag = (i) => i % 17;
const wave = (i) => 100 + 50 * Math.sin(i / 8);

test('regenerate redraws a normal signature with smoothing', () => {
  const json = JSON.stringify(continuousStroke(48, zigzag));
  for (const options of [SMOOTHED, SMOOTHED_VARIABLE]) {
    const { api, calls } = createPad(options);
    api.regenerate(json);
    assert.ok(calls.bezierCurveTo.length > 0);
    assert.equal(api.getSignature().length, 48);
  }
});

test('smoothed curves pass through the sampled pen points', () => {
  const stroke = continuousStroke(120, wave);
  const { api, calls } = createPad(SMOOTHED);
  api.regenerate(stroke);

  assert.ok(calls.bezierCurveTo.length > 10);
  for (const args of calls.bezierCurveTo) {
    const [x, y] = args.slice(4);
    const onStroke = stroke.some((p) => Math.abs(p.lx - x) < 1e-6 && Math.abs(p.ly - y) < 1e-6);
    assert.ok(onStroke, 'curve ends at (' + x + ', ' + y + ') which is not a pen point');
  }
});

test('regenerate draws a long continuous stroke with smoothing in bounded time', () => {
  const json = JSON.stringify(continuousStroke(10000, zigzag));
  for (const options of [SMOOTHED, SMOOTHED_VARIABLE, LINEAR]) {
    const { api, calls } = createPad(options);
    const started = Date.now();
    api.regenerate(json);
    const elapsed = Date.now() - started;
    assert.ok(elapsed < 3000, 'regenerate took ' + elapsed + 'ms');
    assert.ok(calls.bezierCurveTo.length + calls.lineTo.length > 0);
    assert.equal(api.getSignature().length, 10000);
  }
});
