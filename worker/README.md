# CAPI Relay Worker (`capi.benjaminjyoung.com`)

A zero-dependency **Cloudflare Worker** that accepts conversion events from `benjaminjyoung.com` and `shop.benjaminjyoung.com` and dispatches them in parallel to **Meta CAPI**, **Reddit CAPI**, **Google (GA4 Measurement Protocol)**, and **Microsoft Advertising Offline Conversions**.

## Why Cloudflare Workers?
- **$0/month** on the free tier for typical personal store traffic.
- **No Docker / No Server Maintenance** — runs natively at the edge using Web `fetch` and `crypto.subtle`.
- **Automatic SSL & First-Party Routing** on `capi.benjaminjyoung.com`.

## Project Structure

```text
.
├── .github/workflows/
│   └── deploy.yml        # Automated GitHub Actions deployment
├── client/
│   └── capi-client.js    # Client-side helper for benjaminjyoung.com
├── src/
│   └── worker.js         # Cloudflare Worker entry point
├── .dev.vars.example     # Local dev secrets template
├── .gitignore
├── package.json
├── README.md
└── wrangler.toml         # Cloudflare Worker config
```

## 1. Local Development

```bash
npm install
cp .dev.vars.example .dev.vars
# Fill in your credentials in .dev.vars
npm run dev
```

## 2. Configure Cloudflare Secrets (Production)

Add your API keys as encrypted Cloudflare Worker secrets (either in the Cloudflare dashboard under **Workers & Pages → capi-benjaminjyoung → Settings → Variables and Secrets**, or via Wrangler CLI):

```bash
npx wrangler secret put META_PIXEL_ID
npx wrangler secret put META_ACCESS_TOKEN
npx wrangler secret put REDDIT_PIXEL_ID
npx wrangler secret put REDDIT_ACCESS_TOKEN
npx wrangler secret put GA4_MEASUREMENT_ID
npx wrangler secret put GA4_API_SECRET
npx wrangler secret put MS_DEV_TOKEN
npx wrangler secret put MS_CUSTOMER_ID
npx wrangler secret put MS_ACCOUNT_ID
npx wrangler secret put MS_ACCESS_TOKEN
```

*(Optional: add `META_TEST_EVENT_CODE` while testing in Meta Events Manager.)*

## 3. Set Up Automated GitHub Deploys

1. Create a Cloudflare **Account API Token** with the **Edit Cloudflare Workers** permission.
2. In your GitHub repo, go to **Settings → Secrets and variables → Actions** and add:
   - `CLOUDFLARE_API_TOKEN`: The API token you created.
   - `CLOUDFLARE_ACCOUNT_ID`: Your Cloudflare Account ID.
3. Push to `main`. GitHub Actions (`.github/workflows/deploy.yml`) will automatically run `cloudflare/wrangler-action@v4` and deploy your Worker.

## 4. Connect `capi.benjaminjyoung.com`

Once your domain is on Cloudflare DNS, uncomment the `routes` block in `wrangler.toml` (or add a Custom Domain in the Worker's **Settings → Domains & Routes** tab):

```toml
routes = [
  { pattern = "capi.benjaminjyoung.com", custom_domain = true }
]
```

## Client-Side Usage

Include `client/capi-client.js` in your site layout:

```js
trackConversion('Lead', 'evt_12345', { currency: 'USD', value: 0 }, { email: 'collector@example.com' });
trackConversion('DownloadedFramingGuide');
```
