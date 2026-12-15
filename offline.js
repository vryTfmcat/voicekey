const status = document.querySelector('#offline');
const show = (text) => {
  if (status) status.textContent = text;
};
if ('serviceWorker' in navigator) {
  navigator.serviceWorker
    .register('./sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then(() => show('离线可用'))
    .catch(() => show('离线缓存不可用'));
} else {
  show('本机运行');
}
