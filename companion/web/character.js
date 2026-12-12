const STARTUP_TIMEOUT_MS = 8000;
const FALLBACK_TIMEOUT_MS = 2000;

async function mountFallback(container) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FALLBACK_TIMEOUT_MS);
  try {
    const response = await fetch('/assets/acai.svg', { credentials: 'same-origin', signal: controller.signal });
    if (!response.ok) throw new Error('阿财的备用形象无法读取');
    const document = new DOMParser().parseFromString(await response.text(), 'image/svg+xml');
    if (document.querySelector('parsererror') || document.documentElement.localName !== 'svg') {
      throw new Error('阿财的备用形象无效');
    }
    container.replaceChildren(container.ownerDocument.importNode(document.documentElement, true));
  } finally {
    clearTimeout(timer);
  }
}

export async function mountCharacter(container, { initialState, onMode }) {
  let view;
  let fallback;
  const controller = new AbortController();
  const { signal } = controller;
  const timer = setTimeout(() => controller.abort(), STARTUP_TIMEOUT_MS);

  function useFallback() {
    if (fallback) return fallback;
    view?.dispose();
    view = null;
    delete container.dataset.animation;
    delete container.dataset.playback;
    container.dataset.renderer = 'fallback';
    fallback = mountFallback(container).catch(() => {
      const seal = container.ownerDocument.createElement('span');
      seal.className = 'character-seal';
      seal.textContent = '财';
      container.replaceChildren(seal);
    }).then(() => onMode('fallback'));
    return fallback;
  }

  try {
    const timeout = new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error('阿财的 3D 形象加载超时')), { once: true });
    });
    const loading = import('./character-3d.js').then(({ createCharacter3D }) => createCharacter3D(container, {
      initialState, signal, onFailure: useFallback,
    }));
    view = await Promise.race([loading, timeout]);
    container.dataset.renderer = '3d';
    onMode('3d');
  } catch {
    await useFallback();
  } finally {
    clearTimeout(timer);
  }

  return {
    update(state) { view?.update(state); },
    hitAbacus(point) { return view?.hitAbacus(point) ?? false; },
    rotate() { view?.rotate(); },
    dispose() { view?.dispose(); },
  };
}
