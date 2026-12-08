# Install prompts on Android and iOS

Sources:
- https://web.dev/learn/pwa/installation-prompt
- https://web.dev/articles/promote-install
- https://developer.mozilla.org/en-US/docs/Web/API/Window/beforeinstallprompt_event

## Android / Chromium: `beforeinstallprompt` (web.dev, verbatim pattern)
```js
let deferredPrompt;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();          // stop the default mini-infobar
  deferredPrompt = e;          // keep it for later
  showInAppInstallPromotion(); // your own UI
});
installButton.addEventListener('click', async () => {
  deferredPrompt.prompt();
  const { outcome } = await deferredPrompt.userChoice; // 'accepted' | 'dismissed'
  deferredPrompt = null;       // the event can only be used once
});
```
- Listen for `appinstalled` to hide the promotion and record the install.
- **When to prompt (web.dev):** where users are most engaged — e.g. in the side menu, **after a critical journey such as completing an order**, or after sign-up. For CleanConnect: after the first booking is confirmed.

## iOS / iPadOS: no prompt event
- If the browser does not fire `beforeinstallprompt`, **there is no way to trigger the browser's install prompt** (web.dev). On platforms that allow manual install, like iOS, show **instructions** instead.
- iOS 16.4+: *Share → Add to Home Screen* works in Safari, Chrome, Edge, Firefox, Orion (MDN).
- Show the hint only in the browser, never inside the installed app. CSS from web.dev:
```css
#installInstructions { display: none }
@media (display-mode: browser) { #installInstructions { display: block } }
```
- JS check: `matchMedia('(display-mode: standalone)').matches || navigator.standalone === true` (the second is iOS Safari's legacy flag).

## CleanConnect rules
- One dismissible promotion, never on first load, never blocking content. Remember a dismissal for 30 days (localStorage).
- iOS hint shows the Share glyph and two short steps, in EN and ES.
