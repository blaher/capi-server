const ALLOWED_ORIGINS = new Set([
  'https://benjaminjyoung.com',
  'https://shop.benjaminjyoung.com',
  'http://localhost:1313'
]);

const REDDIT_STANDARD_EVENTS = new Set([
  'PageVisit',
  'ViewContent',
  'Search',
  'AddToCart',
  'AddToWishlist',
  'Purchase',
  'Lead',
  'SignUp'
]);

function getCorsHeaders(origin) {
  const allowedOrigin = ALLOWED_ORIGINS.has(origin) ? origin : 'https://benjaminjyoung.com';
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Vary': 'Origin'
  };
}

function jsonResponse(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...getCorsHeaders(origin)
    }
  });
}

async function hashSHA256(value) {
  if (!value) return undefined;
  const normalized = String(value).trim().toLowerCase();
  const encoded = new TextEncoder().encode(normalized);
  const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';

    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: getCorsHeaders(origin)
      });
    }

    // Health check endpoint
    if (url.pathname === '/health' && request.method === 'GET') {
      return jsonResponse({ status: 'ok', timestamp: new Date().toISOString() }, 200, origin);
    }

    // Event relay endpoint
    if (url.pathname === '/event' && request.method === 'POST') {
      let body;
      try {
        body = await request.json();
      } catch {
        return jsonResponse({ error: 'Invalid JSON body' }, 400, origin);
      }

      const {
        event_name,
        event_id,
        event_source_url,
        user_data = {}, // { email, phone, fbp, fbc, rdt_cid, gclid, msclkid, ga_client_id }
        custom_data = {} // { value, currency, content_name }
      } = body;

      if (!event_name || !event_id) {
        return jsonResponse({ error: 'event_name and event_id are required' }, 400, origin);
      }

      const clientIp =
        request.headers.get('cf-connecting-ip') ||
        (request.headers.get('x-forwarded-for') || '').split(',')[0].trim();
      const userAgent = request.headers.get('user-agent') || '';
      const eventTimeSeconds = Math.floor(Date.now() / 1000);
      const eventTimeISO = new Date().toISOString();

      // Dispatch to all configured platforms in parallel
      const [meta, reddit, google, microsoft] = await Promise.allSettled([
        sendToMeta(env, { event_name, event_id, eventTimeSeconds, event_source_url, clientIp, userAgent, user_data, custom_data }),
        sendToReddit(env, { event_name, event_id, eventTimeISO, clientIp, userAgent, user_data, custom_data }),
        sendToGoogle(env, { event_name, event_id, user_data, custom_data }),
        sendToMicrosoft(env, { event_name, eventTimeISO, user_data, custom_data })
      ]);

      return jsonResponse({
        status: 'processed',
        event_id,
        results: { meta, reddit, google, microsoft }
      }, 200, origin);
    }

    return jsonResponse({ error: 'Not found' }, 404, origin);
  }
};

// 1. META CONVERSIONS API
async function sendToMeta(env, { event_name, event_id, eventTimeSeconds, event_source_url, clientIp, userAgent, user_data, custom_data }) {
  if (!env.META_PIXEL_ID || !env.META_ACCESS_TOKEN) return 'skipped: missing credentials';

  const hashedEmail = await hashSHA256(user_data.email);
  const hashedPhone = await hashSHA256(user_data.phone);

  const payload = {
    data: [{
      event_name,
      event_time: eventTimeSeconds,
      event_id,
      event_source_url,
      action_source: 'website',
      user_data: {
        client_ip_address: clientIp,
        client_user_agent: userAgent,
        em: hashedEmail ? [hashedEmail] : undefined,
        ph: hashedPhone ? [hashedPhone] : undefined,
        fbp: user_data.fbp,
        fbc: user_data.fbc
      },
      custom_data
    }]
  };

  if (env.META_TEST_EVENT_CODE) {
    payload.test_event_code = env.META_TEST_EVENT_CODE;
  }

  const res = await fetch(`https://graph.facebook.com/v21.0/${env.META_PIXEL_ID}/events?access_token=${env.META_ACCESS_TOKEN}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

// 2. REDDIT CONVERSIONS API
async function sendToReddit(env, { event_name, event_id, eventTimeISO, clientIp, userAgent, user_data, custom_data }) {
  if (!env.REDDIT_PIXEL_ID || !env.REDDIT_ACCESS_TOKEN) return 'skipped: missing credentials';

  const isStandard = REDDIT_STANDARD_EVENTS.has(event_name);
  const [hashedEmail, hashedPhone, hashedIp] = await Promise.all([
    hashSHA256(user_data.email),
    hashSHA256(user_data.phone),
    hashSHA256(clientIp)
  ]);

  const payload = {
    events: [{
      event_at: eventTimeISO,
      event_type: {
        tracking_type: isStandard ? event_name : 'Custom',
        custom_event_name: isStandard ? undefined : event_name
      },
      click_id: user_data.rdt_cid,
      user: {
        email: hashedEmail,
        phone_number: hashedPhone,
        ip_address: hashedIp,
        user_agent: userAgent
      },
      event_metadata: {
        conversion_id: event_id,
        currency: custom_data.currency,
        value_decimal: custom_data.value
      }
    }]
  };

  const res = await fetch(`https://ads-api.reddit.com/api/v2.0/conversions/events/${env.REDDIT_PIXEL_ID}`, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${env.REDDIT_ACCESS_TOKEN}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });
  return res.json();
}

// 3. GOOGLE (GA4 MEASUREMENT PROTOCOL)
async function sendToGoogle(env, { event_name, event_id, user_data, custom_data }) {
  if (!env.GA4_MEASUREMENT_ID || !env.GA4_API_SECRET) return 'skipped: missing credentials';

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

  const res = await fetch(`https://www.google-analytics.com/mp/collect?measurement_id=${env.GA4_MEASUREMENT_ID}&api_secret=${env.GA4_API_SECRET}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return { ok: res.ok, status: res.status };
}

// 4. MICROSOFT ADVERTISING (OFFLINE CONVERSIONS)
async function sendToMicrosoft(env, { event_name, eventTimeISO, user_data, custom_data }) {
  if (!env.MS_ACCESS_TOKEN || !env.MS_DEV_TOKEN) return 'skipped: missing credentials';
  if (!user_data.msclkid && !user_data.email) return 'skipped: requires msclkid or email';

  const hashedEmail = await hashSHA256(user_data.email);

  const payload = {
    OfflineConversions: [{
      ConversionName: event_name,
      ConversionTime: eventTimeISO,
      ConversionValue: custom_data.value,
      ConversionCurrencyCode: custom_data.currency || 'USD',
      MicrosoftClickId: user_data.msclkid,
      HashedEmailAddress: hashedEmail
    }]
  };

  const res = await fetch('https://campaign.api.bingads.microsoft.com/CampaignManagement/v13/OfflineConversions/Apply', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${env.MS_ACCESS_TOKEN}`,
      'DeveloperToken': env.MS_DEV_TOKEN,
      'CustomerId': env.MS_CUSTOMER_ID,
      'CustomerAccountId': env.MS_ACCOUNT_ID,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });
  return res.json();
}
