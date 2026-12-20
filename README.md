<img src="assets/icons/logo.svg" width="96" alt="Vishnu+ logo">

# Vishnu+

[![Latest release](https://img.shields.io/github/v/release/harishnukala90/vishnu-plus)](https://github.com/harishnukala90/vishnu-plus/releases)
[![License: MIT](https://img.shields.io/github/license/harishnukala90/vishnu-plus)](LICENSE)

Vishnu+ is an unofficial, local-only attendance dashboard for signed-in students of the Vishnu People portal. It adds a paper-themed dashboard without replacing or modifying the portal's own React interface.

## Features

- Dashboard attendance totals, semester overview, subject cards, and warnings
- Period-wise attendance history
- Current and week-based timetable views
- Subject analytics and attendance calculations
- Holiday list, notes, and dashboard holiday state
- Light and dark paper themes
- Full-page portal overlay with a one-click switch back to the original site
- Local Settings, subject colors, demo mode, and capture export

## Screenshots

> Screenshots are captured in Demo mode (**Settings > Advanced**) so no real student data appears.

![Dashboard (light theme)](docs/screenshots/dashboard-light.png)
![Timetable (light theme)](docs/screenshots/timetable-light.png)
![Holidays (light theme)](docs/screenshots/holidays-light.png)
![Dashboard (dark theme)](docs/screenshots/dashboard-dark.png)

## Privacy

- Vishnu+ uses read-only GET requests to same-origin `/api/college/*` and `/api/auth/session-check` paths.
- It never sends POST, PUT, or DELETE requests.
- Captured data stays in Chrome local storage on this device.
- Nothing is sent to a developer server or third-party service.
- Exported captures may contain personal portal data and should remain private.

## Install

1. Download `vishnu-plus-1.0.0.zip` from [Releases](https://github.com/harishnukala90/vishnu-plus/releases).
2. Unzip the archive to a folder on your computer.
3. Open `chrome://extensions`.
4. Enable **Developer mode**.
5. Click **Load unpacked** and select the unzipped folder.
6. Sign in to `https://www.vishnupeople.in` and open a `/student*` page. The Vishnu+ overlay opens when enabled.

Reload the extension after updating icon or manifest files, then hard-refresh the portal tab.

## Development

```bash
npm install
npm test
npm run icons
npm run package
```

- `npm test` runs calculation, adapter, capture, view, theme, and packaging checks.
- `npm run icons` renders the light SVG logo into Chrome PNG icon sizes.
- `npm run package` creates `dist/vishnu-plus-1.0.0.zip`.

The real-data adapter check can be run with a private export:

```bash
node tests/portal-adapter.test.js "<private-export-path>"
```

If the export is missing, the test is skipped cleanly.

## Project structure

```text
VishnuPlus/
├── manifest.json
├── popup.html / popup.css / popup.js (overlay app UI)
├── background.js
├── content.js
├── main-world.js
├── dashboard/
├── modules/
├── data/
├── assets/
│   └── icons/ (theme SVGs and PNG extension icons)
├── scripts/
├── tests/
└── dist/
```

## Disclaimer

Vishnu+ is an unofficial student project and is not affiliated with, endorsed by, or maintained by the college or the Vishnu People portal.
