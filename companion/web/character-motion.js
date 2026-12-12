export const RESTING_SMILE = 0.43;
const OPEN_EYES = 0.04;
const FOCUSED_EYES = 0.19;
export const STOW_CLIP = 'stow';
export const WORK_CLIP = 'counting';
export const MANUAL_CLIP = 'try_abacus';

/** Select the desired pose without owning any DSH task facts. */
export function characterMotion({ state, business, patId, celebrationId, reducedMotion, manual }) {
  if (business === 'running' || state === 'running') {
    return { clip: WORK_CLIP, key: 'running', mode: reducedMotion ? 'still' : 'loop', sample: 0.29 };
  }
  if (state === 'pet' && patId) {
    return { clip: 'pet', key: `pet:${patId}`, mode: reducedMotion ? 'still' : 'once', sample: 0.46 };
  }
  if (business === 'ready' && celebrationId) {
    return { clip: 'celebrate', key: `celebrate:${celebrationId}`, mode: reducedMotion ? 'still' : 'once', sample: 0 };
  }
  if (manual) return { clip: MANUAL_CLIP, key: MANUAL_CLIP, mode: reducedMotion ? 'still' : 'once', sample: 0.43 };
  if (state === 'sleeping') return { clip: 'sleep', key: state, mode: reducedMotion ? 'still' : 'periodic', sample: 0 };
  if (state === 'idle') return { clip: 'idle', key: state, mode: reducedMotion ? 'still' : 'periodic', sample: 0 };
  return { clip: 'idle', key: state, mode: 'still', sample: 0 };
}

/** Play the same prop handoff in either direction, including mid-gesture reversals. */
export function workTransition(current, desired, { reducedMotion, finished }) {
  if (reducedMotion) return desired;
  const working = desired.clip === WORK_CLIP;
  if (current?.clip === WORK_CLIP && working) return desired;
  if (current?.clip === STOW_CLIP && current.reverse === !working && finished) return desired;
  if (working || current?.clip === WORK_CLIP || current?.clip === STOW_CLIP) {
    return { clip: STOW_CLIP, key: working ? 'stow:in' : 'stow:out', mode: 'once', reverse: !working };
  }
  return desired;
}

export function patReaction(time) {
  return Math.max(0, Math.min(1, (time - 0.07) / 0.23, (0.81 - time) / 0.27));
}

export function characterEyes({ state, hovered, dragging }) {
  if (dragging) return 'open';
  if (state === 'sleeping') return 'closed';
  if (state === 'pet' || state === 'running') return 'smile';
  if (hovered || ['waiting', 'blocked', 'ready'].includes(state)) return 'open';
  return 'smile';
}

export function characterBlink({ clip, mode }, time, expression = 'smile', workPat = 0) {
  if (expression === 'closed') return 1;
  if (expression === 'open') return OPEN_EYES;
  if (clip === 'pet') {
    const smile = mode === 'still' ? 0.93 : patReaction(time);
    return RESTING_SMILE + (0.99 - RESTING_SMILE) * smile;
  }
  if ([WORK_CLIP, STOW_CLIP, MANUAL_CLIP].includes(clip)) {
    return FOCUSED_EYES + (0.99 - FOCUSED_EYES) * workPat;
  }
  if (clip !== 'idle' || mode !== 'periodic') return RESTING_SMILE;
  const blink = Math.max(0, Math.min(1, (time - 1.32) / 0.075, (1.61 - time) / 0.13));
  return RESTING_SMILE + (1 - RESTING_SMILE) * blink;
}
