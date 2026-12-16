const show = (text) => {
  window.__voicekeyOfflineStatus = text;
  const status = document.querySelector('#offline');
  if (status) status.textContent = text;
  window.dispatchEvent(new CustomEvent('voicekey:offline', { detail: text }));
};

if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  let registered = false;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloading) {
      reloading = true;
      location.reload();
    }
  });

  const registerSW = () => {
    if (registered) return;
    registered = true;
    show('缓存离线资源中…');
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => {
        reg.update().catch(() => {});
        return navigator.serviceWorker.ready;
      })
      .then(() => show('离线可用'))
      .catch(() => show('离线缓存不可用'));
  };

  const shouldDefer = !hadController && document.documentElement.dataset.deferSw === '1';
  if (shouldDefer) {
    show('待引擎就绪后缓存');
    const fallbackTimer = setTimeout(registerSW, 6000);
    window.addEventListener(
      'voicekey:engine-ready',
      () => {
        clearTimeout(fallbackTimer);
        registerSW();
      },
      { once: true },
    );
  } else {
    registerSW();
  }
} else {
  show('本机运行');
}
