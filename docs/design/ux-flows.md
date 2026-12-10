# UX flows — CleanConnect SF (customer site and Agent Console)

Owner: Wren (UX). Status: design, wave 1. Routes are proposals; Iris's `docs/07-app-spec.md` is binding where they differ. Visual direction: Sable (`docs/design/visual-spec.md`). Strings: `public/i18n/{en,es}.json` and `console/public/i18n/en.json`.

Principles: one main action per screen, in the thumb zone. The total price (service price + 5% booking fee) is always visible before the confirm button. Nothing pretends to work: payments and the background-check vendor are not connected, so those screens say so (section 6). Browse without an account; sign in only at "send request".

## 1. Personas and priorities

| Persona | Need | Design consequence |
|---|---|---|
| Recurring homeowner (priority) | Same cleaner, repeat bookings | Saved address, same cleaner re-booked from the Bookings tab (recurring schedules and discounts are out of this build, D-019) |
| STR host / property manager (priority) | Fast, repeatable turnovers | Last-used service default, saved addresses, "Book again" (later) |
| Cleaner (one-handed, bilingual) | Accept/decline fast, see price first | Bottom tabs, large buttons, price and net amount shown |
| Admin (leader's staff) | Review pending cleaners, see bookings and fees | Read-mostly lists, no role editing |
| Console user (leader) | Safe approvals | Diff with markers, confirm step, authenticator code |

## 2. Information architecture

### Customer site (static PWA)

| Route | Screen | Access | Tab |
|---|---|---|---|
| `/` | Home: ZIP search, segments, trust, install hint | public | Home |
| `/search` | Results list, filters sheet | public | Find a cleaner |
| `/cleaners/:id` | Profile, services, reviews, "Book {name}" | public | Find a cleaner |
| `/book/:cleanerId` | Booking flow (full-screen modal, 4 steps) | public until step 4 submit | (modal) |
| `/bookings` | Upcoming / Past; `/bookings/:id` detail, cancel, review | signed in | Bookings |
| `/dashboard` | Role-aware: customer dashboard, or the cleaner's Today (an `admin` is redirected to `/admin`) | signed in | Account or Today |
| `/jobs`, `/jobs/:id` | Cleaner jobs list and job detail (`job.html`) | cleaner | Jobs |
| `/schedule` | Weekly availability and blocked dates | cleaner | Schedule |
| `/earnings` | Completed jobs and amounts received (payouts not connected) | cleaner | Earnings |
| `/onboarding` | Cleaner onboarding (resumable draft) | cleaner | none |
| `/admin` | Admin views (`?view=overview\|users\|cleaners\|bookings\|fees`) | role `admin` + authenticator (`aal2`) | none |
| `/how-it-works`, `/resources` | Content | public | footer + Account |
| `/signin`, `/signup`, `/reset` | Auth (`/signup` shows the closed state when the flag is off) | public | none |
| `/offline` | Offline fallback page | cached | none |

Tab bars (3 to 5, labelled, always visible, never disabled; empty states live inside):

- Customer: Home · Find a cleaner · Bookings · Account (`nav.home`, `nav.search`, `nav.bookings`, `nav.account`).
- Cleaner: Today `/dashboard` · Jobs `/jobs` · Schedule `/schedule` · Earnings `/earnings` · Account `/account` (`cleaner.dash.title`, `nav.jobs`, `nav.schedule`, `nav.earnings`, `nav.account`).
- Admin: `/admin` with a segmented control at the top (Overview, Users, Cleaners, Bookings, Fees). It needs role `admin` and an authenticator code (`aal2`); without a factor the user is sent to `/account/security` (`error.mfa_required`). `super_admin` is the Agent Console only and has no page on this site. Admin is a desktop-leaning view, but must work at 320 px.
- Signed out: Home · Find a cleaner · Sign in. Top bar on large screens replaces tabs; Help (`app.help`) is in the same place on every screen (WCAG 3.2.6) and language switch (EN/ES) sits in Account and the top bar.

`/dashboard` renders by `profiles.role`: `customer` (customer dashboard) or `cleaner` ("Today"); an `admin` is redirected to `/admin`. Guards are in the database; the UI only hides. A non-admin who opens `/admin` sees `admin.denied.*`. Role labels: `role.customer`, `role.cleaner`, `role.admin` (`role.super_admin` exists only for display in lists).

### Agent Console (separate site)

| Route | Screen |
|---|---|
| `/` | Agents list (after sign-in and authenticator check) |
| `/agents/:id` | Agent detail + chat |
| `/proposals` | Proposal list; `/proposals/:id` diff review and Approve |
| sign-in, MFA | Shown in place before `/` when there is no valid `aal2` session |

Console tabs: Agents · Proposals (with a count badge, text count not color only). Deploy counter sits in the Proposals header and in the Approve sheet.

## 3. Global states and patterns

| State | Pattern |
|---|---|
| Loading | Skeleton rows; text status in a `role="status"` region (`common.loading`); progress for anything over 1 s |
| Empty | Title, one sentence, one button (see each flow) |
| Error | Inline message next to the field with `aria-describedby`; page-level errors in `role="alert"` with a Retry button; every message says how to fix it |
| Offline | Banner `offline.banner` under the top bar (`role="status"`); cached pages stay readable; actions that need the network are disabled with an explanation, and form input is kept. `offline.back` is announced on reconnect |
| Update | `update.available` toast with `update.cta`; never auto-reloads during a form |
| Pull to refresh | On Bookings, Jobs and Search; always a visible "Refresh" button as the alternative (WCAG 2.5.7) |
| Sheets | `<dialog>`; title is the accessible name; Cancel always present; Esc = Cancel; focus returns to the trigger; dirty form + dismiss shows a discard confirm |
| Install | Android: `install.cta` after the first successful booking request or the 2nd visit. iPhone: `install.ios` hint card (Share, Add to Home Screen), dismissible and remembered, shown on the booking success screen and Home, never as a blocking modal |

## 4. Customer flows

### 4.1 Find a cleaner (search to profile)

1. Home: ZIP field (`home.zip.label`) + primary "Find a cleaner". Or tab "Find a cleaner".
2. `/search?zip=…`: list sorted by rating; filters sheet (service, language, background-check-completed only, sort). Result count announced via `role="status"` (`common.results`).
3. Tap a card to open `/cleaners/:id`: header (name, rating, background-check badge with text), services and prices, reviews, availability, sticky primary button "Book {name}".

States:

| State | Behavior |
|---|---|
| Loading | Skeleton cards + `search.loading` |
| Empty | `search.empty.*` + "Clear filters" |
| Error | `search.error.*` + Retry; invalid ZIP inline (`search.error.zip`, `search.error.area`) |
| Offline | Last results if cached, with banner; otherwise `offline.*` |
| Profile not found | `cleaner.notfound.*` |

Wireframe (mobile, 390 px):

```
┌──────────────────────────────┐
│ CleanConnect SF   [EN|ES] (?)│  top bar: Help in fixed place
├──────────────────────────────┤
│ h1 Find a cleaner            │
│ [ ZIP or city          ] [⚙ Filters]
│ 12 results      Sort: Top rated ▾
│ ┌──────────────────────────┐ │
│ │ Ana M.          ★4.9 (31)│ │
│ │ ✔ Background check done  │ │  badge = icon + text
│ │ Speaks English, Spanish  │ │
│ │ From $120                │ │
│ └──────────────────────────┘ │
│ ┌──────────────────────────┐ │
│ │ …                        │ │
├──────────────────────────────┤
│ Home  [Find]  Bookings  Acct │  tab bar (glass), safe-area padded
└──────────────────────────────┘
```

Focus/reading order: top bar, h1, search field, filters button, count, cards (each card is one link with a full accessible name, `search.card.view`), tab bar. Cards are `<article>` with a single link so VoiceOver does not announce five stops per card.

Acceptance criteria:
- [ ] From Home, entering a valid ZIP and activating the button shows results within 2 taps.
- [ ] Result count is announced after filter changes (live region), and focus is not moved.
- [ ] Empty, error, loading, and offline states each render and use the keys above in EN and ES.
- [ ] Background-check badge always has visible text; its value is `pending`, `completed` or `none` from data, and the UI never shows "completed" unless the data says so.
- [ ] Each card has one tab stop; accessible name includes cleaner name, rating and price.
- [ ] No horizontal scroll at 320 px and 200% zoom.

### 4.2 Booking flow (customer)

Full-screen modal (HIG: multistep tasks are not stacked sheets), 4 steps, Back on every step, "Step 2 of 4" (`common.stepOf`), step title announced and focus moved to the step h2 after each step.

| Step | Fields | Notes |
|---|---|---|
| 1 Service and home | Service, home size (no frequency, no add-ons in this build) | Prefilled from the profile's service; last-used default for returning users |
| 2 Date and time | Date (native date input), arrival window (radio group) | Unavailable windows show text "not available" (`book.time.unavailable`), not only grey. Min 24 h ahead |
| 3 Address | Street, unit, city, ZIP, access notes | Saved addresses offered first (WCAG 3.3.7); `autocomplete` attributes; "Save this address" checkbox |
| 4 Review and book | Read-only summary + price lines + total | Total from the server quote; primary "Request booking for $168.00" |

Sign-in happens at step 4 if signed out: a sheet (`book.signin.*`) with the sign-in form; after success the user returns to step 4 with everything intact. Draft is kept in `sessionStorage` (no sensitive access notes in `localStorage`).

Price lines (step 4), always visible together with the button, not below the fold at 200% (button sticky above safe area, but never covering the focused field, WCAG 2.4.11 — use `scroll-padding-bottom`):

```
 Service price (Standard, 2 bed)   $150.00
 Booking fee (5%)                    $7.50
 ─────────────────────────────────────────
 Total                             $157.50
 The booking fee covers payment protection and support.
 Payments are coming soon. Your cleaner confirms the price with you.
 Free cancellation up to 24 hours before.
 [ Request booking for $157.50 ]        <- thumb zone
```

Wireframe step 2:

```
┌──────────────────────────────┐
│ ‹ Back      Book a clean   ✕ │  ✕ = Cancel (discard confirm if dirty)
│ Step 2 of 4  ●●○○            │
│ h2 Date and time             │
│ Date  [ 12/18/2026      ]    │
│ Arrival window               │
│ (•) Morning, 8 AM to 12 PM   │
│ ( ) Afternoon — not available│
│                              │
│ [ Continue ]                 │
└──────────────────────────────┘
```

States and errors: inline validation on blur and on Continue; the first invalid field gets focus and an error summary is not needed with 1 to 2 fields per screen. Keys: `book.error.*`. Quote loading: `book.review.quoting` with the button disabled and its label explaining why; quote fail: `book.review.quoteError` + Retry. Submit: button becomes `book.cta.confirming`, `aria-busy`. Offline at submit: `book.error.offline`, the draft is kept, and the button is re-enabled on reconnect. Conflict (slot taken): back to step 2 with `book.error.unavailable`. Price changed: stays on step 4 with `book.error.price` and the new total announced.

Success: `book.success.*`, status "Requested" (text + icon), what-happens-next list, "View my booking", "Add to calendar", then the install hint (iPhone) after this critical task.

Booking status model shown to users: Requested → Accepted → Completed; or Declined, Expired ("No reply" after the cleaner reply deadline), Canceled. Status changes announced via `role="status"` (`status.changed`).

Acceptance criteria:
- [ ] A signed-in customer with a saved address reaches the success screen in ≤ 4 screens and ≤ 10 taps (service default kept).
- [ ] The Review screen shows service price, booking fee, and total together, and the total equals the server quote; the request body contains no price field from the client (QA asserts).
- [ ] No fee or total appears only after the confirm tap; the confirm button label contains the total.
- [ ] Signed-out user at step 4 is asked to sign in once; after sign-in they return to step 4 with all data preserved (no re-entry).
- [ ] Address entered once is not asked again in the same or a later booking (saved address offered).
- [ ] Back preserves entered values. Cancel/✕ with changes asks "Discard this booking?" with Keep editing / Discard; Esc behaves as Cancel.
- [ ] After each step, focus is on the new step heading and the title is announced.
- [ ] Every error is shown next to its field, linked with `aria-describedby`, and says how to fix it.
- [ ] Offline submit keeps the draft and shows `book.error.offline`; double-tap on the confirm button creates one booking.
- [ ] Payments-off copy (`book.review.paymentsSoon`, `book.review.noCharge`) is shown while the payments flag is off, and no card form is shown.
- [ ] At 200% text and 320 px the primary button is reachable and not covered by the tab bar or keyboard; focused fields are never obscured.
- [ ] EN and ES key parity passes; ES layouts do not truncate buttons (allow wrap).

### 4.3 Manage reservations (customer)

`/bookings`: segmented control Upcoming / Past, cards with cleaner, date, status, total. Detail: summary, status timeline as text, actions: Cancel booking (confirm sheet; `bookings.cancel.body.free` or `.late`), Review (after completed). To change the date, cancel and book again; there is no reschedule and no messaging in this build.

States: empty (`bookings.empty.*`, button to search), loading skeletons, error (`bookings.error.*`), offline (cached with `bookings.offline`; cancel disabled with reason), declined/expired (`status.declined.help`, `status.expired.help` with "Find a cleaner" button).

Acceptance criteria:
- [ ] Signed-out visit to `/bookings` goes to `/signin` and returns after sign-in.
- [ ] Empty state has exactly one primary button.
- [ ] Cancel requires a confirm step; the destructive button is not the default focus; Keep booking is.
- [ ] Late-cancel copy appears only when starting in under 24 h.
- [ ] Status chips have text, not only color; changes announced politely.
- [ ] Every swipe action has a visible button alternative.

### 4.4 Review after completion

Trigger: booking becomes Completed; the Bookings card shows "Review {name}" and a one-time prompt on next open. Sheet, medium detent: five-star radio group ("1 of 5 stars"…), optional comment, "Send review". One review per booking (`review.already`). Dismiss with a rating or text opens `review.discard.*`.

Acceptance criteria:
- [ ] Stars are a `radiogroup` with arrow-key support and text labels; works by tap with no drag.
- [ ] Submit without a rating shows `review.error.rating` next to the stars and moves focus there.
- [ ] After success, the sheet closes, `review.success` is announced, focus returns to the booking.
- [ ] Only the booking's customer can review, and only once (server enforced; QA tests the 2nd attempt).
- [ ] Failure keeps the typed comment.

## 5. Cleaner flows

### 5.1 Register and profile (onboarding)

Entry: `/signup` with role "Work as a cleaner" or Home "Join CleanConnect". Steps (modal, resumable draft, `cleaner.onboarding.draft`): About you (name, bio, languages, years) → Services and prices (checkboxes with a price field each; shows what the cleaner receives after 15% commission) → Where you work (ZIPs) → Review and submit. Final screen: "Profile submitted" and the honest background-check box (`cleaner.onboarding.bg.*`: Pending, vendor not connected).

Rules: cleaners set their own prices, accept or decline freely, no mandated methods (worker-classification risk: copy never says "assigned" or "required"). No profile photo in this build. Submitting an incomplete profile shows `cleaner.onboarding.error.incomplete` (server code `profile_incomplete`). Status labels: `cleaner.status.*` (draft, pending_review, changes_requested, approved, suspended) with `.help` text.

Acceptance criteria:
- [ ] A cleaner can save a draft and resume; nothing is public until submitted and approved by admin.
- [ ] Price field accepts dollars only; error `cleaner.onboarding.error.price`; the net amount updates live and is announced politely, not on every keystroke (debounced).
- [ ] The background-check status shows Pending, never Completed, while the vendor is not connected.
- [ ] No step asks the same data twice; name from sign-up is prefilled.
- [ ] Copy never implies employment (no "assigned", "required uniform").

### 5.2 Availability

`/dashboard` (Schedule tab): a weekly grid, per weekday two toggles (Morning, Afternoon) as switches with names like "Monday, morning" (`cleaner.schedule.toggle`), plus "Block a date" (date input, no drag). Autosave with `cleaner.schedule.saved` status, error `cleaner.schedule.error`.

Acceptance: switches reachable by keyboard; state is conveyed by text and role, not color; saving error keeps the toggle state and offers Retry.

### 5.3 Accept or decline a booking

Entry: new request row in Today (and push/email later). Request screen shows service, date and window, area only (full address after accept), service price, commission (15%), "You receive", and reply deadline. Two buttons: primary Accept (thumb zone), secondary Decline. Both open a confirm sheet (accept: shows date commitment; decline: optional reason). After either, status announced and the customer is notified.

```
┌──────────────────────────────┐
│ ‹ Today      Booking request │
│ Reply by Dec 12, 5:00 PM     │
│ Standard clean · 2 bed       │
│ Sat Dec 19 · Morning         │
│ Area: Coral Gables 33134     │
│ Full address shared after you accept.
│ Service price        $150.00 │
│ Commission (15%)     −$22.50 │
│ You receive          $127.50 │
│ [ Accept booking ]           │
│ [ Decline booking ]          │
└──────────────────────────────┘
```

States: request already taken or expired (`cleaner.request.error.taken`), time conflict (`.error.conflict`), network error (`.error.generic`, answer not lost), offline (buttons disabled with reason). Completion: "Mark job complete" with confirm (`cleaner.complete.*`) which triggers the customer's review prompt.

Acceptance criteria:
- [ ] Price, commission and net amount are visible before Accept or Decline.
- [ ] The full address and access notes are not in the DOM or API response before accept (QA checks the response).
- [ ] Accept and Decline each need one confirm; double submit does not create two answers; a second cleaner action on an answered request shows `.error.taken`.
- [ ] A declined or expired request tells the customer with a one-tap "find another cleaner".
- [ ] Only the booked cleaner can answer (server enforced).
- [ ] The result is announced (`cleaner.request.accepted` or `.declined`) and focus moves to the list heading.

## 6. Honest "not connected yet" states

| Feature | State shown | Rule |
|---|---|---|
| Payments (booking fee, membership, payouts) | Fees and totals shown as quotes; `book.review.paymentsSoon`, `cleaner.dash.earnings.soon`, `membership.soon.*`; no card form, no "Paid" status | Never show a success, receipt or "Paid" while Stripe is off. A feature flag `payments_enabled` toggles the copy and fields |
| Background check vendor | Badge `pending` / `none` only; `admin.cleaners.bg.vendor` says no partner is connected; no admin control to set Completed by hand | "Completed" can only come from the vendor integration later |
| Notifications | `account.notifications.soon` | No toggles that do nothing |
| Sign-up (D-017) | Closed state below | Flag `signup_open` |

### Sign-up closed state (flag `signup_open = false`)

`/signup` renders `auth.closed.*` instead of the form: explanation only (no email field and no waitlist: D-019 item 4), invite line, "Already invited? Sign in", and "Browse cleaners". Home and How it works keep a "Join" button that leads here. Sign in, reset and Google continue to work for invited accounts. When the flag is true the normal form (`auth.signup.*`) shows; the flag is read at runtime so the switch is a config change.

Acceptance:
- [ ] With the flag off, no password or name field for creating an account appears, and direct POST attempts are not offered by the UI.
- [ ] The closed page has one primary button, "Browse cleaners" (`auth.closed.browse`), and no email field.
- [ ] Sign in link is present; flipping the flag swaps to the form without a code change.

## 7. Auth flows (WCAG 3.3.8, 3.3.7)

- Sign in: email, password (show/hide button with `aria-pressed` and a name), "Continue with Google" (follows Google's branding; accessible name from `auth.google`), Forgot password link. Fields use `autocomplete="username"`/`current-password`, allow paste, no CAPTCHA or puzzle. Error: neutral wording (`auth.signin.error.invalid`), never says which part is wrong.
- Sign up (when open): name, email, password (`new-password`), role choice; then "Check your email" with resend. No second password field (3.3.7); show/hide instead. Minimum password length is 10 characters (D-016); the hint says so and that passphrases work (`auth.signup.password.hint`, `auth.signup.error.password`, `auth.reset.new.error.password`).
- Reset: email, neutral confirmation (`auth.reset.sent.*`, always shown whether or not the account exists), new password screen from the link; expired link error with route back.
- Google return on iPhone installed PWA may land in Safari: if the session isn't present after return, show `auth.google.error` with the email option.
- Session expired: `auth.session.expired`, return to where they were.
- Sign out has a confirm only when there is unsaved work; otherwise one tap.

Acceptance:
- [ ] Password managers fill the form; paste works in every auth field.
- [ ] Wrong credentials show one neutral message in `role="alert"`, focus goes to the message or first field.
- [ ] Reset confirmation is identical for known and unknown emails.
- [ ] Google button has visible text "Continue with Google" in both languages and a 44 px target.
- [ ] After sign-in the user returns to the page they came from (booking step 4, bookings).
- [ ] Rate-limit and network errors have their own messages and keep typed email.

## 8. Admin views (`/admin`, role `admin` + authenticator)

| View | Content | Key actions |
|---|---|---|
| Overview | Counts: users, cleaners, pending, bookings this month | Tap a count to open the list |
| Users | Searchable list, role badge, joined date | Read-only; `admin.users.readonly` (roles are changed only by the leader, D-016/D-018) |
| Cleaners | Pending review queue first; per cleaner: profile, services, background-check status | Approve profile / Request changes (confirm) |
| Bookings | Filter by status, list with customer, cleaner, date, total | Read-only for MVP |
| Fees | Booking fee %, commission %, membership (read-only), "Collected" with `admin.fees.collected.soon` | None; rates are server config, totals computed server-side |

States: loading, empty (`admin.cleaners.pending.empty`, `admin.bookings.empty`), error with retry, denied (`admin.denied.*`).

Wireframe (cleaners):

```
┌──────────────────────────────┐
│ h1 Admin                      │
│ [Overview][Users][Cleaners*][Bookings][Fees]  (scrolls; selected has ✓/underline)
│ Pending review (3)           │
│ ┌──────────────────────────┐ │
│ │ Ana M. · Submitted Dec 8 │ │
│ │ Background check: Pending│ │
│ │ [Approve profile] [Request changes]
│ └──────────────────────────┘ │
│ Vendor note: not connected   │
└──────────────────────────────┘
```

Acceptance:
- [ ] A non-admin gets `admin.denied.*` and the API returns 403 (UI hiding is not security). An `admin` without an authenticator code (`mfa_required`) is sent to `/account/security`. A `super_admin` is not an admin on this site.
- [ ] No control changes a user's role anywhere in the UI.
- [ ] No control sets a background check to Completed.
- [ ] Approve and Request changes each confirm; result announced.
- [ ] Tables reflow to cards at 320 px; sortable headers are buttons.

## 9. Content pages

- **How it works** (`how.*`): customers 4 steps, cleaners 4 steps, fees explained in plain words, trust and safety (honest about the background check), FAQ using `<details>`, CTA at bottom.
- **Resources** (`resources.*`): list of project docs (links to rendered docs or the repository) and external links; external links announce "opens in a new tab" (`resources.link.external`); descriptive link text, never "click here". Empty and error states provided.
- **Offline** (`offline.*`): reached when a navigation fails with no cache; retry button; nav stays usable.
- **Not found** (`notfound.*`).

Acceptance: one h1 per page, landmark regions (header, nav, main, footer), links make sense out of context, all strings from the i18n files.

## 10. Agent Console flows (English only)

### 10.1 Sign-in and authenticator

1. Email + password or "Continue with Google". 2. If no factor: enroll TOTP (QR with alt text, manual key with a Copy button, 6-digit code). 3. Else enter the code. 4. Non-`super_admin` accounts see `console.noaccess.*` and a Sign out button. Errors: `console.signin.error.*`, `console.mfa.error.*` with lockout minutes. Idle sign-out: warning dialog `console.session.idle.*` 60 s before 15 minutes.

Acceptance:
- [ ] A normal user account cannot reach any console screen except `console.noaccess`.
- [ ] Code input is `inputmode="numeric"`, `autocomplete="one-time-code"`, accepts paste, no auto-submit that blocks correction.
- [ ] Idle warning is a modal with Stay signed in as the default focus; with no response the user is signed out and sees `console.session.expired`.

### 10.2 Agents list and detail

List: one card per agent: name, model, one-line personality, count of knowledge files; tapping opens `/agents/:id`. Detail: Role, Personality, Model, Knowledge files (collapsible list of file names, `<details>`), and the chat. States: loading, empty, error, not found.

```
┌──────────────────────────────┐
│ h1 Agents                    │
│ ┌──────────────────────────┐ │
│ │ Wren · sonnet            │ │
│ │ Empathetic, curious UX…  │ │
│ │ 9 knowledge files   ›    │ │
│ └──────────────────────────┘ │
├──────────────────────────────┤
│  [Agents]   Proposals (2)    │
└──────────────────────────────┘
```

### 10.3 Chat

Message list is `role="log"` (`aria-live="off"` while streaming, then one polite announcement `console.chat.done` when the reply completes); input fixed at the bottom with Send; Stop button while streaming; offline keeps typed text. Each message is labelled with the speaker (visible text, not only alignment). When an agent returns a proposal, a card in the chat links to "Review proposal".

Acceptance:
- [ ] Streaming text does not interrupt the screen reader; completion is announced once.
- [ ] Enter sends only via the button on touch; Cmd/Ctrl+Enter sends on desktop; Esc does not clear text.
- [ ] Rate-limit and generic errors keep the user's message.
- [ ] Stop halts streaming and announces `console.chat.stopped`.

### 10.4 Review a proposal and Approve (to main)

1. `/proposals` list: title, agent, file count, gate chips "Security: Passed", "QA: Waiting" (icon + text), multi-select checkboxes to combine into one commit (D-006), deploy counter header ("7 of 20 this month", with a meter and text).
2. Detail: summary, file list; per file a diff view with `+` and `-` text markers, line numbers, and the labels "Added line" / "Removed line" for screen readers (`console.diff.line.*`); summary "{n} lines added, {m} removed". Flagged SQL banner (`console.proposals.flag.sql`, D-018). Denied-path proposals show `console.diff.denied` and cannot be approved.
3. Approve button (`console.approve.cta`) is disabled until security and QA both pass; the reason is text next to it (`console.approve.disabled`), not only a disabled style.
4. Tap Approve to open the confirm sheet: "Commit to main?", files and line totals, deploy impact (`console.approve.confirm.deploy` or `.nodeploy`), warning at 14+ (checkbox `console.deploys.warn.ack`, D-007), at 20 a typed phrase (`console.deploys.override.phrase`) plus the code, the authenticator code field, buttons Cancel and "Commit to main" (destructive style, not default focus; default focus is the code field).
5. Working: `console.approve.working`, buttons disabled. Success: `console.approve.success.*` with commit short SHA and a GitHub link. Failure: specific messages (wrong code, locked, conflict with main, checks changed, offline, generic) and nothing is committed on failure.

```
┌──────────────────────────────┐
│ ‹ Proposals                  │
│ h1 Add search filters        │
│ From Kai · 3 files · +42 −7  │
│ Security: Passed  QA: Passed │
│ ▸ public/js/search.js        │
│   12  const zip = …          │
│ − 13  const z = el.value     │
│ + 13  const z = el.value.trim()
│ [ Reject ]   [ Approve and commit ]
└──────────────────────────────┘
   sheet:
 Commit to main?  3 files, +42 −7
 This uses a production deploy: 8 of 20 this month.
 Authenticator code [ 123456 ]
 [Cancel]  [Commit to main]
```

Acceptance criteria:
- [ ] Approve is disabled with a text reason until both gates show Passed; any later fail disables it again.
- [ ] Diff lines carry `+`/`-` characters and accessible labels; color is never the only signal; contrast ≥ 4.5:1 in light and dark.
- [ ] The confirm sheet cannot be skipped; no code means no commit; wrong code shows `console.approve.error.code` and does not close the sheet.
- [ ] Counter shows the used/20 value; at 14 or more the acknowledgment checkbox is required; at 20 the phrase and code are both required.
- [ ] Docs-only batches show "no production deploy".
- [ ] Reject has its own confirm sheet and keeps the chat.
- [ ] Multi-select shows a combined summary and one commit; the button says "Approve {count} proposals".
- [ ] Success announces the commit SHA; a failure announces the reason with `role="alert"` and focus moves to it.
- [ ] Focus is trapped in the sheet and returns to the Approve button on cancel.

## 11. Accessibility notes (WCAG 2.2 AA)

- Targets: 44×44 px minimum (never under 24, SC 2.5.8). Spacing between adjacent targets ≥ 8 px.
- Focus: visible ring ≥ 3:1; sticky tab bar and bottom action bars use `scroll-padding-bottom`/`scroll-margin` so focused fields aren't hidden (2.4.11).
- Focus order follows reading order; step and sheet changes move focus to the heading or first field and restore it on close.
- Landmarks: skip link first, `header`, `nav aria-label`, `main`, `footer`. One h1 per view; the route change updates `document.title` and announces the new title.
- Forms: visible labels, never placeholder-only; required marked in text; errors via `aria-describedby`, field `aria-invalid`; error summary only if more than 3 errors.
- Live regions: `role="status"` for results counts, saved confirmations, offline/online; `role="alert"` for errors; console log announces once on completion.
- Status never by color alone (chips have text; diff has +/-; badges have icons and text; calendar availability has text).
- Zoom and reflow: works at 320 px and 400% zoom; ES text is up to 30% longer so buttons wrap rather than truncate.
- Motion/transparency: `prefers-reduced-motion` removes sheet and tab transitions (cross-fade or none); `prefers-reduced-transparency` makes glass bars opaque (Sable).
- Language: `lang` on `<html>` follows the selected language; names in other languages (e.g. "Español" in the switch) get `lang="es"`. Use `Intl` with `en-US`/`es-US` for dates and money.
- Auth: no cognitive tests; paste and password managers allowed (3.3.8).
- Consistent help: `app.help` in the same top-bar position on every customer screen (3.2.6).
- Gestures: pull to refresh and swipe have button alternatives; no drag-only controls (2.5.7); star rating is not drag.

## 12. Copy contract (where strings live)

Files: `public/i18n/en.json`, `public/i18n/es.json` (flat dot-keys, identical key sets and `{placeholders}`), `console/public/i18n/en.json`. The skills mention `public/js/i18n/`; this task uses `public/i18n/` — Iris's spec decides, and the files can be moved without changing keys. Rules: no string concatenation, use placeholders; format dates, numbers and money with `Intl` (never inside the strings); plural variants use a `.one` suffix where present (`common.results.one`); ES uses "usted".

| Prefix | Where used |
|---|---|
| `app.*`, `nav.*`, `common.*`, `footer.*` | shell, tab bar, shared buttons and labels |
| `home.*`, `install.*` | Home, install hint |
| `search.*` | Search and filters |
| `cleaner.*` | Public profile (`cleaner.profile`, `.about`, `.badge.bg.*`), cleaner onboarding (`cleaner.onboarding.*`), schedule (`cleaner.schedule.*`), cleaner dashboard (`cleaner.dash.*`), request answer (`cleaner.request.*`), complete (`cleaner.complete.*`) |
| `service.*` | Service names and sizes (frequency and add-on keys are unused, see below) |
| `book.*` | Booking flow, price review, success, errors |
| `bookings.*`, `status.*` | Reservation list, detail, cancel; status names and help |
| `review.*` | Review sheet |
| `dash.*` | Customer dashboard (`dash.customer.*`) and shared dashboard strings |
| `admin.*` | Admin views |
| `membership.*` | Membership coming-soon |
| `how.*`, `resources.*` | Content pages |
| `auth.*` | Sign in, sign up, closed sign-up (`auth.closed.*`), reset, session, sign out |
| `account.*` | Account tab |
| `offline.*`, `update.*`, `notfound.*`, `error.*` | System states |
| `console.*` | Agent Console (English only): `console.signin`, `.mfa`, `.session`, `.agents`, `.agent`, `.chat`, `.proposals`, `.diff`, `.approve`, `.deploys` |

Status keys the server returns map as: `requested`, `accepted`, `declined`, `canceled`, `expired`, `completed` to `status.<value>`; service ids `standard`, `deep`, `moveout`, `str`, `postconstruction` to `service.<id>`; background-check states `pending`, `completed`, `none` to `cleaner.badge.bg.<value>`. Server error codes should map to the `*.error.*` keys listed in each flow; the server returns codes, not sentences.

Server error codes and their keys (07 section 5): `sign_in_required` `error.signin.required`; `not_allowed` `error.forbidden`; `mfa_required` `error.mfa_required` (plus redirect); `invalid_zip` `search.error.zip` / `book.error.zip`; `area_not_served` `search.error.area`; `too_soon` `book.error.date`; `slot_unavailable` `book.error.unavailable`; `price_changed` `book.error.price`; `rate_limited` `error.rate`; `request_taken` `cleaner.request.error.taken`; `window_conflict` `cleaner.request.error.conflict`; `invalid_transition` `error.invalid_transition`; `already_reviewed` `review.already`; `invalid_rating` `review.error.rating`; `profile_incomplete` `cleaner.onboarding.error.incomplete`; `payments_not_enabled` `error.payments_not_enabled`; `background_checks_not_enabled` `error.background_checks_not_enabled`; HTTP 503 `unavailable` `error.unavailable`; anything else `error.generic.body`. Enum keys: `status.<booking_status>` (including `status.expired`, `status.expired.help`, `status.expired.cleanerHelp`), `cleaner.status.<cleaner_status>`, `county.<county>`, `role.<user_role>`.

Unused keys (kept so nothing breaks; builders must not render them, because the features are out of this build per D-019 and 07 section 3): `service.addon.*`, `service.frequency.*`, `book.frequency.label`, `book.addons.label`, `book.review.discount`, `bookings.detail.reschedule`, `bookings.detail.contact`, `search.sort.nearest`, `search.card.distance`, `cleaner.onboarding.photo`, `cleaner.onboarding.photo.alt`, `cleaner.onboarding.error.photoSize`, `cleaner.onboarding.error.photoType`, `auth.closed.email`, `auth.closed.thanks`, `auth.closed.error`, `cleaner.dash.membership.cta`, `cleaner.dash.membership.notified`. A later decision can bring them back.

Open items for the team: the exact reply deadline for cleaners is assumed 24 h (Iris to confirm); `book.success.body` expects a formatted `{deadline}`; whether `/signup` role choice includes "cleaner" in closed state (invite only). Resolved by D-019: no waitlist, password minimum 10, admin at `/admin`.
