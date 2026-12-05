// Mantém o Telegram Web executando ciclos de atualização em aba totalmente oculta.
(() => {
  if (window.__CC_tg_visibility) return;
  window.__CC_tg_visibility = true;

  const defineVisibility = (object, key, value) => {
    try {
      Object.defineProperty(object, key, {
        configurable: true,
        get: () => value,
      });
    } catch (_) {}
  };

  defineVisibility(Document.prototype, 'hidden', false);
  defineVisibility(Document.prototype, 'visibilityState', 'visible');
  defineVisibility(Document.prototype, 'webkitHidden', false);
  defineVisibility(Document.prototype, 'webkitVisibilityState', 'visible');

  const nativeCaf = window.cancelAnimationFrame.bind(window);
  const fakeCallbacks = new Map();
  let fakeId = 1e9;

  window.requestAnimationFrame = (callback) => {
    const id = ++fakeId;
    const timer = setTimeout(() => {
      fakeCallbacks.delete(id);
      callback(performance.now());
    }, 16);
    fakeCallbacks.set(id, timer);
    return id;
  };
  window.cancelAnimationFrame = (id) => {
    const timer = fakeCallbacks.get(id);
    if (timer != null) {
      clearTimeout(timer);
      fakeCallbacks.delete(id);
      return;
    }
    nativeCaf(id);
  };

})();
