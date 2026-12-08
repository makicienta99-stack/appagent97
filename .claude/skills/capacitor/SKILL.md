---
name: capacitor
description: "Plan and build a Capacitor wrapper (phase 2) for the CleanConnect cleaner app: native push, background location, camera, App Store. Use only when a native capability is required."
---

# Capacitor (phase 2)

- Use it only when the PWA can't do the job: App Store listing, background location / geofenced check-in, push without installing to the Home Screen, reliable background uploads, NFC/Bluetooth locks, widgets or Live Activities.
- Same web code (`public/`) inside native iOS/Android shells. Plugins: Push Notifications, Geolocation, Camera, Filesystem.
- Apple guideline 4.2 rejects bare web wrappers, so ship real native value (push, camera checklists, location check-in).
- Cleaning is a physical service, so Stripe stays allowed (no Apple in-app purchase required).
- Building the shells needs Xcode/Android Studio on the leader's machine. That is outside the no-servers web deploy and needs a new decision entry before starting.
