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

  // 1. Fire browser pixels with the shared eventId for deduplication
  if (typeof fbq === 'function') {
    fbq('track', eventName, customData, { eventID: eventId });
  }
  if (typeof rdt === 'function') {
    rdt('track', eventName, { ...customData, conversionId: eventId });
  }

  // 2. Send matching event to your CAPI server
  fetch('https://capi.benjaminjyoung.com/event', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    keepalive: true, // Ensures request completes even if user navigates away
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

// Example usage:
// trackConversion('Lead', 'evt_12345', { currency: 'USD', value: 0 }, { email: 'collector@example.com' });
