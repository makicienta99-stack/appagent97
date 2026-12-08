# Example 03: "Discard changes?" confirmation for the reschedule sheet

**Context:** Reschedule sheet (large detent). HIG: support swipe to dismiss; if there are unsaved changes, confirm with an action sheet; pair Done with Cancel.

| Trigger | No changes | Unsaved changes |
|---|---|---|
| Swipe down / tap Cancel / press Esc | Close sheet, focus returns to "Reschedule" button | Show action sheet below |

**Action sheet (EN / ES)**
- Title: "Discard your changes?" / "¿Descartar tus cambios?"
- Message: "Your booking will keep its current time." / "Tu reserva mantendrá su horario actual."
- **Keep editing** / **Seguir editando** — default, bold, first in focus order
- **Discard changes** / **Descartar cambios** — destructive style (red **and** the word "Discard")

**Done** saves, shows a status message "Rescheduled to Fri, Dec 20, 9–11 AM" (`role="status"`), and closes.

**Accessibility notes:** the sheet is a `<dialog>` with `aria-labelledby` → "Reschedule"; grabber has the label "Resize"; focus is trapped in the sheet and returned on close; destructive option is not distinguished by color alone.
