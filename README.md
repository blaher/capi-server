# Conversion API (CAPI) Server

A lightweight Node.js (Express) server designed to run at `capi.benjaminjyoung.com`. It accepts client-side events from `benjaminjyoung.com` and forwards them in parallel to multiple advertising and analytics Conversion APIs with proper event deduplication.

## Supported Platforms

| Platform | Method | Custom Events | Notes |
| :--- | :--- | :--- | :--- |
| **Meta** | Conversions API (`v21.0`) | Yes (`trackCustom`) | Supports deduplication via `event_id` and `fbp`/`fbc` cookies. |
| **Reddit** | Conversions API (`v2.0`) | Yes (`Custom` type) | Automatically maps standard vs. custom events; deduplicates via `conversion_id`. |
| **Google** | GA4 Measurement Protocol | Yes (normalized) | Event names are lowercased with underscores. Import into Google Ads as needed. |
| **Microsoft** | Bing Ads Offline Conversions | Yes | Stubbed for `ApplyOfflineConversions`; requires OAuth token and `msclkid` or email. |
| **OpenAI** | N/A | N/A | OpenAI does not currently offer an advertising Conversions API. |

---

## Installation & Setup

1. **Install dependencies:**
   ```bash
   npm init -y
   npm install express cors dotenv
   ```

2. **Enable ES Modules:**
   Add `"type": "module"` to your `package.json`:
   ```json
   {
     "type": "module"
   }
   ```

3. **Configure Environment Variables:**
   Create a `.env` file in the root directory:
   ```env
   PORT=3000

   # Meta
   META_PIXEL_ID=your_meta_pixel_id
   META_ACCESS_TOKEN=your_meta_access_token
   META_TEST_EVENT_CODE= # Optional: remove in production

   # Reddit
   REDDIT_PIXEL_ID=your_reddit_pixel_id
   REDDIT_ACCESS_TOKEN=your_reddit_conversion_access_token

   # Google (GA4 Measurement Protocol)
   GA4_MEASUREMENT_ID=G-XXXXXXXXXX
   GA4_API_SECRET=your_ga4_api_secret

   # Microsoft Ads (Offline Conversions)
   MS_DEV_TOKEN=your_dev_token
   MS_CUSTOMER_ID=your_customer_id
   MS_ACCOUNT_ID=your_account_id
   MS_ACCESS_TOKEN=your_oauth_access_token
   ```

4. **Start the server:**
   ```bash
   node server.js
   ```

---

## API Reference

### `POST /event`

Forwards an event to all configured platforms in parallel.

**Request Body:**
```json
{
  "event_name": "Lead",
  "event_id": "evt_12345",
  "event_source_url": "https://benjaminjyoung.com/contact",
  "user_data": {
    "email": "collector@example.com",
    "phone": "+15551234567",
    "fbp": "fb.1.123456789.987654321",
    "fbc": "fb.1.123456789.AbCdEfGh",
    "rdt_cid": "reddit_click_id",
    "msclkid": "microsoft_click_id",
    "ga_client_id": "GA1.1.123456789.987654321"
  },
  "custom_data": {
    "value": 0,
    "currency": "USD",
    "content_name": "Commission Inquiry"
  }
}
```

* **`event_name`** *(required)*: Standard or custom event name.
* **`event_id`** *(required)*: Unique identifier shared with browser pixels for deduplication.
* **`user_data`**: Sensitive fields (`email`, `phone`, client IP) are automatically hashed using SHA-256 on the server before dispatch.

**Response:**
```json
{
  "status": "processed",
  "event_id": "evt_12345",
  "results": {
    "meta": { "status": "fulfilled", "value": {} },
    "reddit": { "status": "fulfilled", "value": {} },
    "google": { "status": "fulfilled", "value": {} },
    "microsoft": { "status": "fulfilled", "value": "skipped: missing credentials" }
  }
}
```

---

## Client-Side Usage

Include this helper on `benjaminjyoung.com` to automatically fire browser pixels and send the matching CAPI event:

```javascript
function getCookie(name) {
  const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
  return match ? match[2] : undefined;
}

function getQueryParam(param) {
  return new URLSearchParams(window.location.search).get(param) || undefined;
}

function trackConversion(eventName, eventId = crypto.randomUUID(), customData = {}, userData = {}) {
  const metaStandard = ['PageView', 'ViewContent', 'Search', 'AddToCart', 'AddToWishlist', 'InitiateCheckout', 'AddPaymentInfo', 'Purchase', 'Lead', 'CompleteRegistration'];
  const redditStandard = ['PageVisit', 'ViewContent', 'Search', 'AddToCart', 'AddToWishlist', 'Purchase', 'Lead', 'SignUp'];

  // Meta Pixel deduplication
  if (typeof fbq === 'function') {
    const method = metaStandard.includes(eventName) ? 'track' : 'trackCustom';
    fbq(method, eventName, customData, { eventID: eventId });
  }

  // Reddit Pixel deduplication
  if (typeof rdt === 'function') {
    if (redditStandard.includes(eventName)) {
      rdt('track', eventName, { ...customData, conversionId: eventId });
    } else {
      rdt('track', 'Custom', { customEventName: eventName, ...customData, conversionId: eventId });
    }
  }

  // Server-side CAPI dispatch
  fetch('https://capi.benjaminjyoung.com/event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    body: JSON.stringify({
      event_name: eventName,
      event_id: eventId,
      event_source_url: window.location.href,
      custom_data: customData,
      user_data: {
        ...userData,
        fbp: getCookie('_fbp'),
        fbc: getCookie('_fbc'),
        rdt_cid: getQueryParam('rdt_cid') || getCookie('_rdt_uuid'),
        msclkid: getQueryParam('msclkid'),
        ga_client_id: getCookie('_ga')
      }
    })
  }).catch(err => console.error('CAPI Error:', err));
}

// Examples:
// trackConversion('Lead', 'evt_12345', { currency: 'USD', value: 0 }, { email: 'collector@example.com' });
// trackConversion('DownloadedFramingGuide');
```

## CORS Configuration

By default, `server.js` allows requests from:
* `https://benjaminjyoung.com`
* `https://shop.benjaminjyoung.com`
* `http://localhost:1313`

Update the `cors()` origin array in `server.js` if you need to add staging or preview domains.