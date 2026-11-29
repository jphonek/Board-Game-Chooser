Board Game Chooser - PWA (React + Vite)

## Run locally

1. Install Node.js (>=16). In the project root run:
   npm install
   npm run dev

2. Build and preview:
   npm run build
   npm run preview

## Google Sheets library

The game library is read from the configured Google Sheet. Editing and adding games use the Google Apps Script web app configured in `src/views/LibraryView.jsx`; the app submits a change and reloads the sheet to confirm it was saved.

For browser editing to work, deploy the Apps Script as a web app at the `/exec` URL, and ensure its `doPost` handler accepts the cell-update and `addRow` payloads used by the app. A `/dev` URL is only for script editors and is not suitable for a published GitHub Pages app. The web app must be accessible to the app's users; an unauthenticated public deployment also means anyone who obtains its URL can submit edits, so only enable that access if public editing is intended.

The sheet must be readable by the app's Google Sheets API key. Restrict that key to the Sheets API and the deployed site’s referrers in Google Cloud.
