/** Convert visual state to playback without owning any DSH task facts. */
export function characterMotion({ state, business, patId, celebrationId, reducedMotion }) {
  if (state === 'pet' && patId) {
    return { clip: 'pet', key: `pet:${patId}`, mode: reducedMotion ? 'still' : 'once', sample: 0.34 };
  }
  if (business === 'ready' && celebrationId) {
    return { clip: 'celebrate', key: `celebrate:${celebrationId}`, mode: reducedMotion ? 'still' : 'once', sample: 0 };
  }
  if (state === 'running') return { clip: 'counting', key: state, mode: reducedMotion ? 'still' : 'loop', sample: 0.29 };
  if (state === 'sleeping') return { clip: 'sleep', key: state, mode: reducedMotion ? 'still' : 'periodic', sample: 0 };
  if (state === 'idle') return { clip: 'idle', key: state, mode: reducedMotion ? 'still' : 'periodic', sample: 0 };
  return { clip: 'idle', key: state, mode: 'still', sample: 0 };
}

/** Fit one blink into the existing idle animation without scheduling extra frames. */
export function characterBlink({ clip, mode }, time) {
  if (clip === 'sleep') return 1;
  if (clip !== 'idle' || mode !== 'periodic') return 0;
  const start = 1.32;
  const end = 1.61;
  return Math.max(0, Math.min(1, (time - start) / 0.075, (end - time) / 0.13));
}
