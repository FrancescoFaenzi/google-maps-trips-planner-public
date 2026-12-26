# Security Policy

## Supported Versions

Security fixes are applied to the latest snapshot on the `main` branch.

| Branch | Supported |
| ------ | --------- |
| `main` | Yes |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately through GitHub's built-in **Private Vulnerability Reporting**:

1. Open the **Security** tab of this repository.
2. Select **Advisories** -> **Report a vulnerability**.
3. Include:
   - Affected component or endpoint (e.g., frontend parser, `/api/import-maps-list`, `/api/sync-maps-lists`, `/api/verify-booking`, or `/api/transit-route`).
   - Clear reproduction steps or a minimal proof of concept.
   - Expected impact and any suggested remediation.

We aim to acknowledge reports promptly and coordinate a fix before public disclosure.

## Security & Deployment Best Practices

- **Google Maps API Key (`VITE_GOOGLE_MAPS_API_KEY`)**: Never commit real API keys. Always restrict your browser key in Google Cloud Console by **HTTP referrer** (e.g. `http://localhost:3000/*` or your production domain), limit it strictly to **Maps JavaScript API**, **Places API (New)**, and **Routes API**, and set daily quota limits and billing alerts.
- **Public Deployments**: If you host the Express backend (`server.ts`) on a public server, place it behind a reverse proxy with rate limiting and origin/access controls suited to your deployment.
- **Local Data & Backups**: All saved places, lists, itineraries, and group preferences are stored locally in your browser's `IndexedDB`. Only import Takeout archives, shared list URLs, and `.json` workspace backups from sources you trust.
