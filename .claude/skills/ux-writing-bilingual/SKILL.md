---
name: ux-writing-bilingual
description: "Write clear CleanConnect interface copy in English and Spanish (Haitian Creole later): labels, errors, empty states, notifications, translation-ready strings. Use for any user-facing text."
---

# UX writing (EN/ES)

- **Voice:** warm, direct, trustworthy. Use short sentences, plain words and active voice; use "you".
- **Buttons:** verb + object ("Book cleaning", "Approve and commit"). Never just "OK" or "Submit".
- **Errors:** say what happened and how to fix it, with no blame ("That code expired. We sent a new one."). Link the error to its field.
- **Prices:** always show the total, including the booking fee, before confirmation.
- **Strings:** keep them in `public/i18n/en.json` and `es.json` (console: `console/public/i18n/en.json`) with keys like `booking.confirm.title`. No string concatenation; use placeholders (`{date}`).
- **Spanish:** neutral Latin American Spanish suited to South Florida, using "usted" for transactional and legal text. Plan for about 30% longer text.
- **Formats:** set `lang` on `<html>` (and on parts in another language); format dates, times and currency with `Intl` (en-US / es-US).
- Legal and pricing text is translated by a human, not only by machine.
