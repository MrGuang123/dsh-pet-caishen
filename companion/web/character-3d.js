import {
  AnimationMixer, Box3, DataTexture, DirectionalLight, EquirectangularReflectionMapping, FloatType, Group,
  HemisphereLight, LoopOnce, LoopRepeat, NeutralToneMapping, OrthographicCamera, PMREMGenerator, RGBAFormat,
  Raycaster, Scene, Vector2, Vector3, WebGLRenderer,
} from './vendor/three/three.module.js';
import { GLTFLoader } from './vendor/three/examples/jsm/loaders/GLTFLoader.js';
import {
  characterBlink, characterEyes, characterMotion, MANUAL_CLIP, patReaction, STOW_CLIP, WORK_CLIP, workTransition,
} from './character-motion.js';

const MODEL_URL = '/assets/models/acai-desktop.glb';
const TURN_STEP = Math.PI / 3;
const TURN_DURATION = 0.26;
const HANDOFF_BLEND = 0.14;
const IDLE_INTERVAL_MS = 8000;
const MIN_DEVICE_SCALE = 1.5;
const MAX_DEVICE_SCALE = 2;
const REQUIRED_CLIPS = ['idle', WORK_CLIP, 'pet', 'sleep', 'celebrate', STOW_CLIP, MANUAL_CLIP];

/** Bake broad studio reflections once, with no visible background. */
function studioReflection(renderer) {
  const width = 128;
  const height = 64;
  const pixels = new Float32Array(width * height * 4);
  const softbox = new Vector3(-0.45, 0.62, 0.72).normalize();
  const bounce = new Vector3(0.68, 0.20, 0.71).normalize();
  const direction = new Vector3();
  for (let row = 0; row < height; row++) {
    const latitude = ((row + 0.5) / height - 0.5) * Math.PI;
    for (let column = 0; column < width; column++) {
      const longitude = ((column + 0.5) / width - 0.5) * 2 * Math.PI;
      direction.set(Math.cos(longitude) * Math.cos(latitude), Math.sin(latitude), Math.sin(longitude) * Math.cos(latitude));
      const white = 0.30 + 0.16 * direction.y
        + 2.9 * Math.max(0, direction.dot(softbox)) ** 10
        + 1.15 * Math.max(0, direction.dot(bounce)) ** 7;
      pixels.set([white, white, white, 1], (row * width + column) * 4);
    }
  }
  const source = new DataTexture(pixels, width, height, RGBAFormat, FloatType);
  source.mapping = EquirectangularReflectionMapping;
  source.needsUpdate = true;
  const pmrem = new PMREMGenerator(renderer);
  try {
    return pmrem.fromEquirectangular(source);
  } finally {
    source.dispose();
    pmrem.dispose();
  }
}

function releaseModel(model) {
  if (!model) return;
  const materials = new Set();
  const textures = new Set();
  model.traverse((object) => {
    if (!object.isMesh) return;
    object.geometry.dispose();
    object.skeleton?.dispose();
    for (const material of [object.material].flat()) materials.add(material);
  });
  for (const material of materials) {
    for (const value of Object.values(material)) if (value?.isTexture) textures.add(value);
    material.dispose();
  }
  for (const texture of textures) {
    texture.image?.close?.();
    texture.dispose();
  }
}

export async function createCharacter3D(container, { signal, onFailure, initialState }) {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  let renderer, model, mixer, observer, reflection, head;
  let frameTimer, restTimer, lastFrame;
  let disposed = false;
  let visible = false;
  let dragging = false;
  let reducedMotion = false;
  let state, motion, action, finished;
  let expression, lookUp = false, workPatAt;
  let width = 0, height = 0;
  let angle = 0.12, targetAngle = angle;
  let turn;
  const eyes = [];
  const abacus = [];
  const raycaster = new Raycaster();
  const pointer = new Vector2();
  const abacusBounds = new Box3();
  const partBounds = new Box3();

  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0.01, 10);
  const pivot = new Group();
  const size = new Vector3();
  const center = new Vector3();

  function pause() {
    clearTimeout(frameTimer);
    clearTimeout(restTimer);
    frameTimer = restTimer = lastFrame = undefined;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    pause();
    observer?.disconnect();
    canvas.removeEventListener('webglcontextlost', failed);
    mixer?.stopAllAction();
    if (model) mixer?.uncacheRoot(model);
    releaseModel(model);
    reflection?.dispose();
    renderer?.dispose();
    if (renderer && !renderer.getContext().isContextLost()) renderer.forceContextLoss();
    canvas.remove();
  }

  function failed() {
    if (disposed) return;
    dispose();
    onFailure();
  }

  function drawer() {
    const workPat = workPatAt === undefined || reducedMotion || dragging ? 0 : patReaction((performance.now() - workPatAt) / 1000);
    const blink = characterBlink(motion, action.time, expression, workPat);
    for (const { influences, index } of eyes) influences[index] = blink;
    pivot.rotation.y = angle;
    const nod = workPat * 0.085 - (lookUp ? 0.07 : 0);
    if (head && nod) head.rotateX(nod);
    try {
      renderer.render(scene, camera);
    } finally {
      if (head && nod) head.rotateX(-nod);
    }
  }

  function scheduleFrame() {
    if (disposed || !visible || !width || !height || frameTimer !== undefined) return;
    const frameInterval = motion?.mode === 'periodic' && !turn ? 1000 / 15 : 1000 / 24;
    const delay = lastFrame === undefined ? 0 : Math.max(0, frameInterval - (performance.now() - lastFrame));
    frameTimer = setTimeout(drawFrame, delay);
  }

  function drawFrame() {
    frameTimer = undefined;
    if (disposed || !visible) return;
    try {
      const now = performance.now();
      const delta = dragging || lastFrame === undefined ? 0 : Math.min(0.1, (now - lastFrame) / 1000);
      lastFrame = now;
      mixer.update(delta);
      if (turn) {
        turn.progress = Math.min(1, turn.progress + delta / TURN_DURATION);
        const ease = 1 - (1 - turn.progress) ** 3;
        angle = turn.from + (targetAngle - turn.from) * ease;
        if (turn.progress === 1) turn = undefined;
      }
      drawer();
      if (dragging) lastFrame = undefined;
      else if (finished && (motion.clip === STOW_CLIP || (motion.clip === 'celebrate' && !state.celebrationId))) update(state);
      else if (action.isRunning() || turn) scheduleFrame();
      else {
        lastFrame = undefined;
        if (motion.mode === 'periodic') {
          clearTimeout(restTimer);
          restTimer = setTimeout(() => {
            restTimer = undefined;
            if (!disposed && visible && !dragging && motion.mode === 'periodic') {
              finished = false;
              action.reset().play();
              scheduleFrame();
            }
          }, IDLE_INTERVAL_MS);
        }
      }
    } catch {
      failed();
    }
  }

  function resize() {
    const nextWidth = container.clientWidth;
    const nextHeight = container.clientHeight;
    if (!nextWidth || !nextHeight) return;
    const scale = Math.min(Math.max(window.devicePixelRatio || 1, MIN_DEVICE_SCALE), MAX_DEVICE_SCALE);
    if (width === nextWidth && height === nextHeight && renderer.getPixelRatio() === scale) return;
    width = nextWidth;
    height = nextHeight;
    const aspect = width / height;
    // Fit the cloud base and leave space above the hat for the celebration jump.
    const halfHeight = Math.max(size.y * 0.56, Math.max(size.x, size.z) * 0.57 / aspect);
    camera.left = -halfHeight * aspect;
    camera.right = halfHeight * aspect;
    camera.top = halfHeight + size.y * 0.018;
    camera.bottom = -halfHeight + size.y * 0.018;
    camera.updateProjectionMatrix();
    renderer.setDrawingBufferSize(width, height, scale);
    scheduleFrame();
  }

  function play(next) {
    let start;
    if (motion?.clip === STOW_CLIP && next.clip === STOW_CLIP) start = action.time;
    const blendFrom = motion?.clip === WORK_CLIP && next.clip === STOW_CLIP && visible ? action : null;
    if (!blendFrom) mixer.stopAllAction();
    motion = next;
    finished = false;
    action = mixer.clipAction(next.clip).reset();
    action.setLoop(next.mode === 'loop' ? LoopRepeat : LoopOnce, next.mode === 'loop' ? Infinity : 1);
    action.clampWhenFinished = true;
    const { duration } = action.getClip();
    action.time = start ?? (next.reverse ? duration : 0);
    action.setEffectiveTimeScale(next.reverse ? -1 : 1);
    if (next.mode === 'still') {
      action.time = duration * next.sample;
      action.paused = true;
    }
    action.play();
    blendFrom?.crossFadeTo(action, HANDOFF_BLEND, false);
    mixer.update(0);
    container.dataset.animation = next.clip;
    container.dataset.playback = next.mode;
  }

  function update(nextState) {
    if (disposed) return;
    if (nextState.patId !== state?.patId) workPatAt = nextState.state === 'pet' && nextState.business === 'running' ? performance.now() : undefined;
    state = nextState;
    const desired = characterMotion(state);
    let next = workTransition(motion, desired, { reducedMotion: state.reducedMotion, finished });
    // Starting the exit handoff can delay a celebration. Let it finish if the same
    // completion is still being shown when the UI's celebration window expires.
    if (motion?.clip === 'celebrate' && !finished && next.clip === 'idle'
      && state.business === 'ready' && !state.reducedMotion && motion.mode === 'once') {
      next = motion;
    }
    const changed = !motion || motion.key !== next.key || motion.mode !== next.mode;
    const changePose = changed && (!state.dragging || !motion);
    const becomingVisible = state.visible && !visible;
    const dragChanged = dragging !== state.dragging;
    const nextExpression = characterEyes(state);
    const nextLookUp = nextExpression === 'open' && state.hovered && !state.dragging && next.clip === 'idle';
    const faceChanged = expression !== nextExpression || lookUp !== nextLookUp;
    expression = nextExpression;
    lookUp = nextLookUp;
    visible = state.visible;
    dragging = state.dragging;
    reducedMotion = state.reducedMotion;
    if (!visible || changePose || becomingVisible || dragChanged) pause();
    if (reducedMotion && turn) {
      turn = undefined;
      angle = targetAngle;
    }
    if (changePose) play(next);
    if (visible && (changePose || becomingVisible || dragChanged || faceChanged)) scheduleFrame();
  }

  try {
    if (signal.aborted) throw new Error('阿财的 3D 形象加载已取消');
    renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
    renderer.setClearColor(0, 0);
    renderer.toneMapping = NeutralToneMapping;
    renderer.debug.onShaderError = () => { throw new Error('阿财 3D 着色器无法运行'); };
    const response = await fetch(MODEL_URL, { signal, credentials: 'same-origin' });
    if (!response.ok) throw new Error('阿财的 3D 模型无法读取');
    const data = await response.arrayBuffer();
    if (signal.aborted) throw new Error('阿财的 3D 形象加载已取消');
    const gltf = await new GLTFLoader().parseAsync(data, new URL('.', new URL(MODEL_URL, location.href)).href);
    model = gltf.scene;
    if (signal.aborted) throw new Error('阿财的 3D 形象加载已取消');
    if (renderer.getContext().isContextLost()) throw new Error('阿财的 3D 上下文已失效');
    if (!REQUIRED_CLIPS.every((name) => gltf.animations.some((clip) => clip.name === name))) {
      throw new Error('阿财的 3D 动作不完整');
    }
    const anisotropy = Math.min(renderer.capabilities.getMaxAnisotropy(), 4);
    model.traverse((object) => {
      const index = object.morphTargetDictionary?.Blink;
      if (Number.isInteger(index)) eyes.push({ influences: object.morphTargetInfluences, index });
      if (/^Abacus_(?:rods|Bead)/.test(object.name)) abacus.push(object);
      if (object.isMesh) {
        for (const material of [object.material].flat()) {
          if (material.map) material.map.anisotropy = anisotropy;
        }
      }
    });
    if (eyes.length !== 2) throw new Error('阿财的眼部动作不完整');
    head = model.getObjectByName('Head');
    model.animations = gltf.animations;
    const bounds = new Box3().setFromObject(model, true);
    bounds.getCenter(center);
    bounds.getSize(size);
    if (!(size.x > 0 && size.y > 0 && size.z > 0)) throw new Error('阿财的 3D 模型尺寸无效');
    model.position.sub(center);
    pivot.add(model);
    if (renderer.extensions.has('EXT_color_buffer_float') || renderer.extensions.has('EXT_color_buffer_half_float')) {
      reflection = studioReflection(renderer);
      scene.environment = reflection.texture;
      scene.environmentIntensity = 0.85;
    }
    scene.add(pivot, new HemisphereLight(0xf7f9ff, 0xe1d8ca, 0.95));
    const key = new DirectionalLight(0xfffaf4, 1.85);
    key.position.set(-1.8, 2.6, 3.8);
    const fill = new DirectionalLight(0xf1f6ff, 0.65);
    fill.position.set(2, 1.2, 2.5);
    scene.add(key, fill);
    camera.position.set(0, 0.20, 3);
    camera.lookAt(0, 0, 0);

    mixer = new AnimationMixer(model);
    mixer.addEventListener('finished', (event) => { if (event.action === action) finished = true; });
    update(initialState());
    resize();
    if (visible && width && height) drawer();
    container.replaceChildren(canvas);
    canvas.addEventListener('webglcontextlost', failed);
    observer = new ResizeObserver(resize);
    observer.observe(container);
  } catch (error) {
    dispose();
    throw error;
  }

  return {
    update,
    dispose,
    hitAbacus(point) {
      if (!visible || dragging || !point || !abacus.length) return false;
      const rect = canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return false;
      pointer.set((point.x - rect.left) * 2 / rect.width - 1, 1 - (point.y - rect.top) * 2 / rect.height);
      raycaster.setFromCamera(pointer, camera);
      abacusBounds.makeEmpty();
      for (const part of abacus) abacusBounds.union(partBounds.setFromObject(part));
      abacusBounds.expandByScalar(0.012);
      if (!raycaster.ray.intersectsBox(abacusBounds)) return false;
      const [hit] = raycaster.intersectObject(model);
      return Boolean(hit && abacusBounds.containsPoint(hit.point));
    },
    rotate() {
      if (disposed) return;
      targetAngle += TURN_STEP;
      if (reducedMotion || !visible) angle = targetAngle;
      else turn = { from: angle, progress: 0 };
      scheduleFrame();
    },
  };
}
