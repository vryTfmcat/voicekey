const status = document.querySelector('#offline');
const show = (text) => {
  if (status) status.textContent = text;
};
if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !reloading) {
      reloading = true;
      location.reload();
    }
  });
  navigator.serviceWorker
    .register('./sw.js', { updateViaCache: 'none' })
    .then((reg) => {
      reg.update().catch(() => {});
      return navigator.serviceWorker.ready;
    })
    .then(() => show('离线可用'))
    .catch(() => show('离线缓存不可用'));
} else {
  show('本机运行');
}
