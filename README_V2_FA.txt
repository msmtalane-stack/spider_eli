# Spider-Eli V2 (camera-first prototype)

## Files
Replace `index.html`, `style.css`, and `app.js` in the GitHub repository with the matching files from this package. Keep `manifest.webmanifest` and `sw.js` from the existing repository.

## Current functionality
- Minimal camera-first interface; camera starts only after the user taps the permission button.
- Rear camera preference on supported phones.
- Camera off control; camera also stops when the page is hidden.
- Optional clock overlay, still-image capture and preview.
- Existing tasks and reminders stored in browser localStorage.
- Manual JSON backup and restore for tasks/reminders.

## Not implemented yet
- AI vision analysis or live AI conversation.
- Voice recognition or owner voice authentication.
- Real owner lock, encrypted backup, cloud sync, automatic daily backup.
- Reliable alarms while the browser is closed.
- The JSON backup is currently NOT encrypted. Store it privately.

Camera access requires HTTPS (GitHub Pages is HTTPS). This is a prototype, not a native Android app.
