# Sheets and modal flows (Apple HIG)

Source: https://developer.apple.com/design/human-interface-guidelines/sheets (read 2026-12-08)

## Guidance from the HIG
- A sheet helps people perform a **scoped task closely related to their current context**.
- **For complex or prolonged flows, consider alternatives** (e.g. full-screen modal for multistep tasks).
- **Display only one sheet at a time** from the main interface; if a sheet action needs another sheet, close the first.
- **Provide an alternative to Done**: always pair Done with **Cancel** (or Back) so people can leave without saving.
- On iPhone, consider the **medium detent** for progressive disclosure; skip it when content needs full height (compose screens).
- **Include a grabber** in resizable sheets (also works with VoiceOver).
- **Support swiping to dismiss**; if there are **unsaved changes**, confirm with an action sheet.

## CleanConnect usage
| Task | Pattern |
|---|---|
| Pick a date/time | Sheet, medium detent, grabber, Cancel/Done |
| Reschedule booking | Sheet, large detent; swipe-dismiss with edits → "Discard changes?" confirm |
| Full booking flow (service → home details → time → pay) | Full-screen modal with a step indicator and Back, not stacked sheets |
| Rate your cleaner | Sheet, medium detent |
Web: use `<dialog>` with focus moved in and returned on close, `Esc` = Cancel, `aria-labelledby` on the title.
