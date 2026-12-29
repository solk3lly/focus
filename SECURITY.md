# Security Policy

## Supported Versions

Security fixes are applied to the latest release. Please update to the most recent version before reporting an issue.

| Version | Supported |
| :--- | :--- |
| `v0.2.0-rc.*` | Yes |
| `< v0.2.0-rc.1` | No |

## Architecture & Security Model

- **Local-First Storage:** Study data is stored locally in SQLite inside your OS app-data directory. Focus has no telemetry, analytics servers, or user accounts.
- **Google Drive Backup (Optional):** Uses OAuth 2.0 PKCE with the restricted `drive.appdata` scope; refresh tokens are stored in your OS keychain (`keyring`). Per Google's Desktop OAuth public-client model, the embedded `FOCUS_GDRIVE_CLIENT_ID` / `FOCUS_GDRIVE_CLIENT_SECRET` identify the desktop application only and cannot access user data without interactive user consent.
- **Signed In-App Updates:** Desktop updates downloaded via `tauri-plugin-updater` are verified against the embedded Ed25519/Minisign public key before installation.
- **Custom Theme Sanitization:** Imported `.focustheme` files and in-app Theme Studio edits are strictly validated against the 11 core color tokens and 8 swatches with safe CSS color validation and a 100 KB size limit to prevent CSS injection.

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities.

Instead, report privately using **GitHub Security Advisories** (**Security → Advisories → Report a vulnerability** on this repository). Please include:

- A clear description of the vulnerability and potential impact
- Steps to reproduce (or a proof-of-concept)
- Your OS and Focus version

We will acknowledge reports as quickly as possible and coordinate a fix before public disclosure.
