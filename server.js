import express from 'express';
import cors from 'cors';
import crypto from 'crypto';
import 'dotenv/config';

const app = express();
app.use(express.json());

// Restrict CORS to your domains
app.use(cors({
  origin: ['https://benjaminjyoung.com', 'https://shop.benjaminjyoung.com', 'http://localhost:1313']
}));

const hashSHA256 = (value) => {
  if (!value) return undefined;
  return crypto.createHash('sha256').update(String(value).trim().toLowerCase()).digest('hex');
};

app.post('/event', async (req, res) => {
  const {
    event_name,
    event_id,
    event_source_url,
    user_data = {}, // { email, phone, fbp, fbc, rdt_cid, gclid, msclkid, ga_client_id }
    custom_data = {} // { value, currency, content_name }
  } = req.body;

  if (!event_name || !event_id) {
    return res.status(400).json({ error: 'event_name and event_id are required' });
  }

  const clientIp = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const userAgent = req.headers['user-agent'] || '';
  const eventTimeSeconds = Math.floor(Date.now() / 1000);
  const eventTimeISO = new Date().toISOString();

  // Dispatch to all configured platforms in parallel
  const [meta, reddit, google, microsoft] = await Promise.allSettled([
    sendToMeta({ event_name, event_id, eventTimeSeconds, event_source_url, clientIp, userAgent, user_data, custom_data }),
    sendToReddit({ event_name, event_id, eventTimeISO, clientIp, userAgent, user_data, custom_data }),
    sendToGoogle({ event_name, event_id, user_data, custom_data }),
    sendToMicrosoft({ event_name, eventTimeISO, user_data, custom_data })
  ]);

  res.json({
    status: 'processed',
    event_id,
    results: { meta, reddit, google, microsoft }
  });
});

// 1. META CONVERSIONS API
async function sendToMeta({ event_name, event_id, eventTimeSeconds, event_source_url, clientIp, userAgent, user_data, custom_data }) {
  if (!process.env.META_PIXEL_ID || !process.env.META_ACCESS_TOKEN) return 'skipped: missing credentials';

  const payload = {
    data: [{
      event_name,
      event_time: eventTimeSeconds,
      event_id, // Deduplicates against browser fbq('track', ..., { eventID })
      event_source_url,
      action_source: 'website',
      user_data: {
        client_ip_address: clientIp,
        client_user_agent: userAgent,
        em: user_data.email ? [hashSHA256(user_data.email)] : undefined,
        ph: user_data.phone ? [hashSHA256(user_data.phone)] : undefined,
        fbp: user_data.fbp,
        fbc: user_data.fbc
      },
      custom_data
    }]
  };

  if (process.env.META_TEST_EVENT_CODE) {
    payload.test_event_code = process.env.META_TEST_EVENT_CODE;
  }

  const res = await fetch(`https://graph.facebook.com/v21.0/${process.env.META_PIXEL_ID}/events?access_token=${process.env.META_ACCESS_TOKEN}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

// 2. REDDIT CONVERSIONS API
async function sendToReddit({ event_name, event_id, eventTimeISO, clientIp, userAgent, user_data, custom_data }) {
  if (!process.env.REDDIT_PIXEL_ID || !process.env.REDDIT_ACCESS_TOKEN) return 'skipped: missing credentials';

  // Map standard event names to Reddit's tracking types
  const standardEvents = ['PageVisit', 'ViewContent', 'Search', 'AddToCart', 'AddToWishlist', 'Purchase', 'Lead', 'SignUp'];
  const isStandard = standardEvents.includes(event_name);

  const payload = {
    events: [{
      event_at: eventTimeISO,
      event_type: {
        tracking_type: isStandard ? event_name : 'Custom',
        custom_event_name: isStandard ? undefined : event_name
      },
      click_id: user_data.rdt_cid,
      user: {
        email: hashSHA256(user_data.email),
        phone_number: hashSHA256(user_data.phone),
        ip_address: hashSHA256(clientIp),
        user_agent: userAgent
      },
      event_metadata: {
        conversion_id: event_id, // Deduplicates against browser rdt('track', ..., { conversionId })
        currency: custom_data.currency,
        value_decimal: custom_data.value
      }
    }]
  };

  const res = await fetch(`https://ads-api.reddit.com/api/v2.0/conversions/events/${process.env.REDDIT_PIXEL_ID}`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${process.env.REDDIT_ACCESS_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });
  return res.json();
}

// 3. GOOGLE (GA4 MEASUREMENT PROTOCOL)
async function sendToGoogle({ event_name, event_id, user_data, custom_data }) {
  if (!process.env.GA4_MEASUREMENT_ID || !process.env.GA4_API_SECRET) return 'skipped: missing credentials';

  const payload = {
    client_id: user_data.ga_client_id || event_id,
    events: [{
      name: event_name.toLowerCase().replace(/[^a-z0-9_]/g, '_'),
      params: {
        transaction_id: event_id,
        value: custom_data.value,
        currency: custom_data.currency || 'USD',
        ...custom_data
      }
    }]
  };

  const res = await fetch(`https://www.google-analytics.com/mp/collect?measurement_id=${process.env.GA4_MEASUREMENT_ID}&api_secret=${process.env.GA4_API_SECRET}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return { ok: res.ok, status: res.status };
}

// 4. MICROSOFT ADVERTISING (OFFLINE CONVERSIONS STUB)
async function sendToMicrosoft({ event_name, eventTimeISO, user_data, custom_data }) {
  if (!process.env.MS_ACCESS_TOKEN || !process.env.MS_DEV_TOKEN) return 'skipped: missing credentials';
  if (!user_data.msclkid && !user_data.email) return 'skipped: requires msclkid or email';

  // Microsoft requires a SOAP or JSON call to CampaignManagementService ApplyOfflineConversions
  // using ConversionName, ConversionTime (UTC), MicrosoftClickId, HashedEmailAddress, ConversionValue
  const payload = {
    OfflineConversions: [{
      ConversionName: event_name,
      ConversionTime: eventTimeISO,
      ConversionValue: custom_data.value,
      ConversionCurrencyCode: custom_data.currency || 'USD',
      MicrosoftClickId: user_data.msclkid,
      HashedEmailAddress: hashSHA256(user_data.email)
    }]
  };

  // Note: Ensure your Microsoft OAuth access token is refreshed periodically
  const res = await fetch('https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/OfflineConversions/Apply', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${process.env.MS_ACCESS_TOKEN}`,
      'DeveloperToken': process.env.MS_DEV_TOKEN,
      'CustomerId': process.env.MS_CUSTOMER_ID,
      'CustomerAccountId': process.env.MS_ACCOUNT_ID,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });
  return res.json();
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`CAPI Server running on port ${PORT}`));
