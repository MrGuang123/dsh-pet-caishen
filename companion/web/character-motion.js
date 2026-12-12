export const RESTING_SMILE = 0.70;

/** Convert visual state to playback without owning any DSH task facts. */
export function characterMotion({ state, business, patId, celebrationId, reducedMotion }) {
  if (state === 'pet' && patId) {
    return { clip: 'pet', key: `pet:${patId}`, mode: reducedMotion ? 'still' : 'once', sample: 0.46 };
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
  if (clip === 'pet') {
    if (mode === 'still') return 0.95;
    const smile = Math.max(0, Math.min(1, (time - 0.07) / 0.23, (0.81 - time) / 0.27));
    return RESTING_SMILE + (0.99 - RESTING_SMILE) * smile;
  }
  if (clip !== 'idle' || mode !== 'periodic') return RESTING_SMILE;
  const blink = Math.max(0, Math.min(1, (time - 1.32) / 0.075, (1.61 - time) / 0.13));
  return RESTING_SMILE + (1 - RESTING_SMILE) * blink;
}
