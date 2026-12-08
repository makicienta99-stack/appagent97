// Example 03: register the service worker and handle install promotion on Android and iOS.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js'));
}

const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
  (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); // iPadOS reports as Mac
const dismissedUntil = Number(localStorage.getItem('cc-install-dismissed-until') || 0);

let deferredPrompt = null;
const btn = document.getElementById('install');

window.addEventListener('beforeinstallprompt', (e) => {   // Android / Chromium only
  e.preventDefault();
  deferredPrompt = e;
  if (Date.now() > dismissedUntil) btn.style.display = 'inline-block';
});

btn.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice;
  deferredPrompt = null;
  btn.style.display = 'none';
  if (outcome === 'dismissed') {
    localStorage.setItem('cc-install-dismissed-until', String(Date.now() + 30 * 864e5));
  }
});

window.addEventListener('appinstalled', () => { btn.style.display = 'none'; });

// iOS has no beforeinstallprompt: show instructions instead (only in the browser, never installed).
if (isIOS && !isStandalone && Date.now() > dismissedUntil) {
  document.getElementById('ios-hint').classList.add('show');
}
