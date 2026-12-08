# iOS specifics: home-screen web apps and Web Push

Sources:
- https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/
- https://developer.mozilla.org/en-US/docs/Web/API/Push_API
- https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable

## Facts
- **Web Push on iOS/iPadOS requires 16.4+ and the site must be added to the Home Screen** (WebKit). In a Safari tab there is no push.
- Permission must be requested **in response to a user gesture** (a tap), not on load (WebKit).
- Push uses the standard Push API + Notifications API + service worker `push` event; Apple's service is used under the hood, no Apple developer account needed for web push (WebKit).
- Each installed home-screen web app has its **own storage** separate from Safari — a user signed in in Safari is not signed in in the installed app. Design sign-in (OTP code) to happen inside the app.
- Badging API (`navigator.setAppBadge`) works for home-screen web apps on iOS 16.4+ (WebKit).

## CleanConnect implications
- Ask for notifications only after install, on a "Notify me when my cleaner is on the way" button.
- Store push subscriptions in Supabase (`push_subscriptions`, RLS: owner only). Sending needs VAPID private key → Netlify Function env var.
- Native-only needs (background location for cleaners, guaranteed push) are the trigger for the phase-2 Capacitor wrapper.
