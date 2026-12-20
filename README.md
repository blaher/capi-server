# CAPI Relay Server (`capi.benjaminjyoung.com`)

A lightweight Node.js (Express) Conversions API relay server that accepts client-side events from `benjaminjyoung.com` and `shop.benjaminjyoung.com` and dispatches them in parallel to **Meta CAPI**, **Reddit CAPI**, **Google (GA4 Measurement Protocol)**, and **Microsoft Advertising Offline Conversions**.

## Platform Support

| Platform | Status | Notes |
| --- | --- | --- |
| **Meta CAPI** | Supported | Direct REST POST via Graph API v21.0. Supports standard and custom events. |
| **Reddit CAPI** | Supported | Direct REST POST. Automatically maps standard events or wraps custom events as `tracking_type: "Custom"`. |
| **Google (GA4)** | Supported | Uses GA4 Measurement Protocol (import conversions into Google Ads). Normalizes event names to lowercase/underscores. |
| **Microsoft Ads** | Supported (Stub) | Calls `OfflineConversions/Apply`. Requires OAuth2 token refresh and `msclkid` or hashed email. |
| **OpenAI** | N/A | OpenAI does not currently offer an advertising Conversions API or pixel. |

## Project Structure

```text
.
├── .github/workflows/
│   ├── deploy-app-platform.yml
│   └── deploy-droplet.yml
├── client/
│   └── capi-client.js
├── .dockerignore
├── .env.example
├── .gitignore
├── Dockerfile
├── docker-compose.yml
├── package.json
├── README.md
└── server.js
```

## Quick Start (Local)

```bash
npm install
cp .env.example .env
# Edit .env with your API credentials
npm start
```

Server listens on `http://localhost:3000` by default.

## API Endpoint

### `POST /event`

**Request Body:**
```json
{
  "event_name": "Lead",
  "event_id": "evt_12345",
  "event_source_url": "https://benjaminjyoung.com/",
  "custom_data": {
    "currency": "USD",
    "value": 0
  },
  "user_data": {
    "email": "collector@example.com",
    "fbp": "fb.1...",
    "fbc": "fb.1...",
    "rdt_cid": "...",
    "msclkid": "...",
    "ga_client_id": "..."
  }
}
```

### `GET /health`
Returns `{ "status": "ok", "timestamp": "..." }`.

## Client-Side Usage

Include `client/capi-client.js` in your Hugo site's base layout. It automatically extracts cookies/click IDs, deduplicates standard and custom events for Meta (`track` / `trackCustom`) and Reddit (`track` / `Custom`), and fires a `keepalive` request to `https://capi.benjaminjyoung.com/event`.

```js
trackConversion('Lead', 'evt_12345', { currency: 'USD', value: 0 }, { email: 'collector@example.com' });
trackConversion('DownloadedFramingGuide');
```

## Deployment (DigitalOcean)

- **App Platform:** Add `DIGITALOCEAN_ACCESS_TOKEN` as a GitHub Actions secret and keep `.github/workflows/deploy-app-platform.yml`. Set environment variables in the App Platform dashboard.
- **Droplet:** Add `DO_HOST`, `DO_USERNAME`, and `DO_SSH_KEY` as GitHub Actions secrets and keep `.github/workflows/deploy-droplet.yml`. Store `.env` inside `/var/www/capi-server/.env`.
