import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { characterBlink, characterMotion, RESTING_SMILE } from '../companion/web/character-motion.js';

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
  assert.equal(characterBlink(idle, 0), RESTING_SMILE);
  assert.equal(characterBlink(idle, 1.42), 1);
  assert.ok(characterBlink(idle, 1.55) > RESTING_SMILE && characterBlink(idle, 1.55) < 1);
  assert.equal(characterBlink(idle, 1.7), RESTING_SMILE);
  assert.equal(characterBlink(characterMotion({ state: 'idle', reducedMotion: true }), 1.42), RESTING_SMILE);
  assert.equal(characterBlink(characterMotion({ state: 'running' }), 1.42), RESTING_SMILE);
  assert.equal(characterBlink(characterMotion({ state: 'sleeping', reducedMotion: true }), 0), 1);
});

test('a head-pat deepens the smile for one short reaction and supports a still pose', () => {
  const pet = characterMotion({ state: 'pet', patId: 1 });
  assert.equal(characterBlink(pet, 0), RESTING_SMILE);
  assert.ok(characterBlink(pet, 0.38) > 0.97);
  assert.equal(characterBlink(pet, 0.84), RESTING_SMILE);
  const still = characterMotion({ state: 'pet', patId: 1, reducedMotion: true });
  assert.equal(characterBlink(still, 0), characterBlink(still, 0.84));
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
    assert.equal(mesh.weights.length, 1);
    assert.ok(Math.abs(mesh.weights[0] - RESTING_SMILE) < 1e-5);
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

  const goldIndex = model.materials.findIndex(material => material.name === 'Yuanbao satin gold');
  assert.ok(goldIndex >= 0 && model.meshes.some(mesh => mesh.primitives.some(primitive => primitive.material === goldIndex)));
  const gold = model.materials[goldIndex].pbrMetallicRoughness;
  assert.ok(gold.metallicFactor > 0.7 && gold.roughnessFactor < 0.4);

  const pet = model.animations.find(animation => animation.name === 'pet');
  const headTurn = pet.channels.find(channel => model.nodes[channel.target.node].name === 'Head' && channel.target.path === 'rotation');
  const turn = pet.samplers[headTurn.sampler];
  const duration = values(turn.input, 1).at(-1)[0];
  assert.ok(duration >= 0.75 && duration <= 0.90);
  const rotations = values(turn.output, 4);
  const rest = rotations[0];
  const angles = rotations.map(rotation => {
    const dot = rotation.reduce((sum, axis, i) => sum + axis * rest[i], 0);
    return 2 * Math.acos(Math.min(1, Math.abs(dot)));
  });
  const peak = Math.max(...angles);
  assert.ok(peak > 0.07 && peak < 0.13 && angles.at(-1) < 0.003);
  const peakIndex = angles.indexOf(peak);
  assert.ok(angles.slice(1, peakIndex + 1).every((angle, i) => angle >= angles[i] - 0.003));
  assert.ok(angles.slice(peakIndex + 1).every((angle, i) => angle <= angles[peakIndex + i] + 0.003));
});
