import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { characterBlink, characterMotion } from '../companion/web/character-motion.js';

test('a head-pat is independent of job status and celebrations require a completed visual state', () => {
  assert.equal(characterMotion({ state: 'pet', business: 'waiting', patId: 3 }).key, 'pet:3');
  assert.equal(characterMotion({ state: 'blocked', business: 'blocked', celebrationId: 'stale' }).mode, 'still');
  assert.equal(characterMotion({ state: 'ready', business: 'ready' }).clip, 'idle');
  assert.equal(characterMotion({ state: 'ready', business: 'ready', celebrationId: 'completed' }).clip, 'celebrate');
});

test('reduced motion samples still poses for every animated state', () => {
  for (const state of ['running', 'sleeping', 'idle', 'ready', 'pet']) {
    const input = { state, business: state, celebrationId: 'completed', patId: 1 };
    assert.notEqual(characterMotion(input).mode, 'still');
    assert.equal(characterMotion({ ...input, reducedMotion: true }).mode, 'still');
  }
  assert.equal(characterMotion({ state: 'idle' }).mode, 'periodic');
  assert.equal(characterMotion({ state: 'running' }).mode, 'loop');
});

test('the idle blink closes and opens once, including a stable resting pose for sleep', () => {
  const idle = characterMotion({ state: 'idle' });
  assert.equal(characterBlink(idle, 0), 0);
  assert.equal(characterBlink(idle, 1.42), 1);
  assert.ok(characterBlink(idle, 1.55) > 0 && characterBlink(idle, 1.55) < 1);
  assert.equal(characterBlink(idle, 1.7), 0);
  assert.equal(characterBlink(characterMotion({ state: 'idle', reducedMotion: true }), 1.42), 0);
  assert.equal(characterBlink(characterMotion({ state: 'running' }), 1.42), 0);
  assert.equal(characterBlink(characterMotion({ state: 'sleeping', reducedMotion: true }), 0), 1);
});

test('the packaged GLB is self-contained and has the clips required by the renderer', async () => {
  const root = new URL('../assets/models/acai-desktop.glb', import.meta.url);
  const binary = await readFile(root);
  assert.equal(binary.subarray(0, 4).toString(), 'glTF');
  assert.equal(binary.readUInt32LE(4), 2);
  assert.equal(binary.readUInt32LE(8), binary.length);
  const chunkSize = binary.readUInt32LE(12);
  assert.equal(binary.subarray(16, 20).toString(), 'JSON');
  const model = JSON.parse(binary.subarray(20, 20 + chunkSize).toString());
  assert.ok(model.images.every(image => image.bufferView !== undefined && !image.uri));
  assert.ok(model.buffers.every(buffer => !buffer.uri));
  assert.equal(model.skins.length, 1);
  assert.deepEqual(model.animations.map(animation => animation.name).sort(), ['celebrate', 'counting', 'idle', 'pet', 'sleep']);

  for (const name of ['Eye.L', 'Eye.R']) {
    const eye = model.nodes.find(node => node.name === name && node.mesh !== undefined);
    const mesh = model.meshes[eye.mesh];
    assert.deepEqual(mesh.extras.targetNames, ['Blink']);
    assert.deepEqual(mesh.weights ?? [0], [0]);
    assert.ok(mesh.primitives.every(primitive => primitive.targets[0].POSITION !== undefined));
  }

  const joints = new Set(model.skins[0].joints);
  const counting = model.animations.find(animation => animation.name === 'counting');
  const peaks = [];
  const binStart = 20 + chunkSize + 8;
  const values = (index, components) => {
    const accessor = model.accessors[index];
    const view = model.bufferViews[accessor.bufferView];
    const start = binStart + (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
    const stride = view.byteStride ?? components * 4;
    return Array.from({ length: accessor.count }, (_, row) => Array.from({ length: components }, (_, column) => (
      binary.readFloatLE(start + row * stride + column * 4)
    )));
  };
  for (const name of ['Abacus Bead 1', 'Abacus Bead 2', 'Abacus Bead 3']) {
    const node = model.nodes.findIndex((object, index) => object.name === name && joints.has(index));
    assert.ok(node >= 0);
    const channel = counting.channels.find(item => item.target.node === node && item.target.path === 'translation');
    const sampler = counting.samplers[channel.sampler];
    const positions = values(sampler.output, 3);
    const [[x, y, z]] = positions;
    const motion = positions.map(([a, b, c]) => Math.hypot(a-x, b-y, c-z));
    const distance = Math.max(...motion);
    assert.ok(distance > 0.018);
    assert.ok(motion.at(-1) < 0.001);
    peaks.push(values(sampler.input, 1)[motion.indexOf(distance)][0]);
  }
  assert.ok(peaks[0] < peaks[1] && peaks[1] < peaks[2]);
});
