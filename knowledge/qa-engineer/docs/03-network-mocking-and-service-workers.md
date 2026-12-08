# Mocking the network and testing service workers

Sources:
- https://playwright.dev/docs/mock
- https://playwright.dev/docs/network
- https://playwright.dev/docs/service-workers

## Mocking
- `await page.route('**/api/bookings', route => route.fulfill({ status: 200, json: {...} }))` — answer without a server.
- `route.continue()`, `route.abort()`, `route.fetch()` (call the real API then modify the response).
- `page.waitForRequest` / `waitForResponse` to assert what the app sent (`request.postDataJSON()`).
- `context.route` applies to every page in the context.

## Service workers (verbatim facts)
- Service workers are **only supported on Chromium-based browsers** in Playwright.
- Disable with `use: { serviceWorkers: 'block' }` — do this for most tests so mocks with `page.route` aren't bypassed by the SW cache.
- `context.serviceWorkers()` lists them; `context.waitForEvent('serviceworker')` waits for registration.
- The `serviceworker` event fires **before** the worker controls the page — wait for activation:
```js
await page.evaluate(async () => {
  const registration = await window.navigator.serviceWorker.getRegistration();
  if (registration.active?.state === 'activated') return;
  await new Promise(resolve => window.navigator.serviceWorker.addEventListener('controllerchange', resolve));
});
```
- Requests made by the SW are seen by `context.route()` (not `page.route()`); `request.serviceWorker()` is set for them.
- `context.setOffline(true)` to test the offline shell.
