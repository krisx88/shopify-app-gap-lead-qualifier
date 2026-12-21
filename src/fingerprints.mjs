/**
 * Shopify platform verifier + 20 Core High-AOV Growth Apps OS 2.0 3-Layer Fingerprints
 * + 4 Paid Ad Pixels (strictly aligned with PRD Chapter 2.2).
 */

export const ALL_GROWTH_CATEGORIES = [
  'email_sms',
  'subscriptions',
  'reviews_ugc',
  'loyalty',
  'helpdesk',
  'attribution_upsell',
];

export const APP_FINGERPRINTS = [
  // 1-4: email_sms
  {
    slug: 'klaviyo',
    name: 'Klaviyo',
    category: 'email_sms',
    layerA: /(static|a)\.klaviyo\.com\/(onsite\/js\/klaviyo\.js|media\/js)/i,
    layerB: /window\._learnq|klaviyoSubscribe|klaviyo\.push|["']klaviyo["']/i,
    layerC: /klaviyo-form-|data-klaviyo-|klaviyo_onsite/i,
  },
  {
    slug: 'omnisend',
    name: 'Omnisend',
    category: 'email_sms',
    layerA: /(cdn|omnisnippet1)\.omnisend\.com\/|soundest\.net/i,
    layerB: /window\.omnisend|omnisend\.push|omnisnippet/i,
    layerC: /omnisend-dynamic-container|data-omnisend/i,
  },
  {
    slug: 'postscript',
    name: 'Postscript',
    category: 'email_sms',
    layerA: /(sdk|api|cdn)\.postscript\.io\//i,
    layerB: /postscript\.init|window\.__postscript|postscript_shop_id/i,
    layerC: /ps-desktop-popup|postscript-sdk|data-ps-/i,
  },
  {
    slug: 'attentive',
    name: 'Attentive',
    category: 'email_sms',
    layerA: /cdn\.attn\.tv\/[^"'\s]+\/dtag\.js|attentivemobile\.com/i,
    layerB: /__attentive|attentive_creative|attn\.tv/i,
    layerC: /attentive_overlay|id=["']attentive_creative["']/i,
  },

  // 5-7: subscriptions
  {
    slug: 'recharge',
    name: 'Recharge',
    category: 'subscriptions',
    layerA: /static\.rechargecdn\.com\/|rechargeapps\.com\/static/i,
    layerB: /ReChargeWidget|window\.ReCharge|rc_widget/i,
    layerC: /rc-container-wrapper|data-rc-widget|recharge-subscription/i,
  },
  {
    slug: 'skio',
    name: 'Skio',
    category: 'subscriptions',
    layerA: /(cdn|api|app)\.skio\.com\/|skio-plan-picker/i,
    layerB: /skioPlanPicker|window\.skio|skio_selling_plan/i,
    layerC: /skio-plan-picker|data-skio-|class=["'][^"']*skio-/i,
  },
  {
    slug: 'loop_subscriptions',
    name: 'Loop Subscriptions',
    category: 'subscriptions',
    layerA: /loopwork\.co\/|loop-widget\.js|loopsubscriptions\.com/i,
    layerB: /loopProps|window\.loopWidget|loop_subscriptions/i,
    layerC: /loop-subscription-container|id=["']loop-widget["']|data-loop-/i,
  },

  // 8-12: reviews_ugc
  {
    slug: 'judgeme',
    name: 'Judge.me',
    category: 'reviews_ugc',
    layerA: /cdn\.judge\.me\/(assets|widget)/i,
    layerB: /jdgm\.SHOP_DOMAIN|jdgmSettings|judgeme/i,
    layerC: /jdgm-widget|jdgm-preview-badge|data-jdgm-/i,
  },
  {
    slug: 'yotpo',
    name: 'Yotpo',
    category: 'reviews_ugc',
    layerA: /(staticw2|api-cdn|cdn-widgetsrepository)\.yotpo\.com\//i,
    layerB: /yotpo\.initWidgets|yotpoSettings|yotpoTrackConversionData/i,
    layerC: /yotpo-main-widget|yotpo-bottomline|data-yotpo-/i,
  },
  {
    slug: 'okendo',
    name: 'Okendo',
    category: 'reviews_ugc',
    layerA: /cdn-static\.okendo\.io\/|d3hw6dc1ow8pp2\.cloudfront\.net\/reviewsWidget/i,
    layerB: /okeWidgetApi|okendoSubscriberId|window\.okeReviews/i,
    layerC: /data-oke-reviews-|okeReviews-widget|data-oke-star-rating/i,
  },
  {
    slug: 'loox',
    name: 'Loox',
    category: 'reviews_ugc',
    layerA: /(loox\.io|api\.loox\.app)\/widget\//i,
    layerB: /loox_global_hash|window\.LOOX/i,
    layerC: /id=["']looxReviews["']|class=["'][^"']*loox-rating|data-loox-/i,
  },
  {
    slug: 'stamped',
    name: 'Stamped.io',
    category: 'reviews_ugc',
    layerA: /(cdn1\.stamped\.io|cdn-stamped-io\.azureedge\.net)\/files\/widget/i,
    layerB: /StampedFn\.init|stamped_main_widget/i,
    layerC: /id=["']stamped-main-widget["']|stamped-product-reviews-badge|data-stamped-/i,
  },

  // 13-14: loyalty
  {
    slug: 'smile_io',
    name: 'Smile.io',
    category: 'loyalty',
    layerA: /(js|rewards)\.smile\.io\/|@smile-io\/smile-js/i,
    layerB: /SmileUI\.initialize|smile-shopify-init/i,
    layerC: /smile-ui-container|sweettooth-init|data-smile-/i,
  },
  {
    slug: 'loyaltylion',
    name: 'LoyaltyLion',
    category: 'loyalty',
    layerA: /sdk\.loyaltylion\.net\/static\//i,
    layerB: /loyaltylion\.init|window\.loyaltylion/i,
    layerC: /lion-loyalty-widget|data-lion-points|id=["']loyaltylion["']/i,
  },

  // 15-16: helpdesk
  {
    slug: 'gorgias',
    name: 'Gorgias',
    category: 'helpdesk',
    layerA: /(cdn\.gorgias\.io|config\.gorgias\.chat)\//i,
    layerB: /GorgiasChat\.init|gorgias-chat-widget/i,
    layerC: /id=["']gorgias-chat-widget-install-v2["']|id=["']gorgias-chat-container["']/i,
  },
  {
    slug: 'tidio',
    name: 'Tidio',
    category: 'helpdesk',
    layerA: /code\.tidio\.co\/[a-z0-9]+\.js/i,
    layerB: /tidioChatApi|window\.tidioIdentify/i,
    layerC: /id=["']tidio-chat["']|tidio-chat-iframe/i,
  },

  // 17-20: attribution_upsell
  {
    slug: 'triple_whale',
    name: 'Triple Whale',
    category: 'attribution_upsell',
    layerA: /triplewhale-pixel\.b-cdn\.net\/|api\.config-security\.com.*triplewhale/i,
    layerB: /TriplePixel\s*\(|triplePixelData|tw_source/i,
    layerC: /data-triple-whale|triple-pixel/i,
  },
  {
    slug: 'rebuy',
    name: 'Rebuy',
    category: 'attribution_upsell',
    layerA: /(cdn|cached)\.rebuyengine\.com\/onsite\/js\/rebuy\.js/i,
    layerB: /window\.Rebuy|Rebuy\.SmartCart|Rebuy\.Widget/i,
    layerC: /data-rebuy-id|rebuy-cart|rebuy-widget/i,
  },
  {
    slug: 'aftership',
    name: 'AfterShip',
    category: 'attribution_upsell',
    layerA: /(button|widgets|cdn)\.aftership\.com\/|automizely\.com/i,
    layerB: /aftership\.track|automizely_returns/i,
    layerC: /as-track-button|data-aftership-|aftership-returns/i,
  },
  {
    slug: 'privy',
    name: 'Privy',
    category: 'attribution_upsell',
    layerA: /(cdn\.privy\.io\/privy-v2\.js|widget\.privy\.com\/assets\/widget\.js)/i,
    layerB: /_d_site\s*=|Privy\.user|window\.Privy/i,
    layerC: /privy-popup-content|data-account-id[^>]*privy|privy[^>]*data-account-id/i,
  },
];

export const AD_PIXEL_FINGERPRINTS = [
  {
    slug: 'meta_pixel',
    pattern:
      /connect\.facebook\.net\/[^"'\s]*fbevents\.js|fbq\s*\(\s*["']init["']|["']Facebook Pixel["']\s*:\s*\{|facebook[_-]?pixel[_-]?id|facebookPixelId|["']pixelIds["']\s*:\s*\[\s*["']\d{10,}["']|webPixelsManager[\s\S]{0,6000}facebook[_-]?pixel|__TREKKIE_SHIM_QUEUE[\s\S]{0,4000}Facebook Pixel/i,
  },
  {
    slug: 'tiktok_pixel',
    pattern:
      /analytics\.tiktok\.com\/i18n\/pixel\/events\.js|ttq\.load\s*\(|["']TikTok Pixel["']\s*:\s*\{|tiktok[_-]?pixel[_-]?id|tiktokPixelId|webPixelsManager[\s\S]{0,6000}tiktok[_-]?pixel|__TREKKIE_SHIM_QUEUE[\s\S]{0,4000}TikTok/i,
  },
  {
    slug: 'google_ads_ga4',
    pattern:
      /googletagmanager\.com\/gtag\/js\?id=(G-|AW-)|googletagmanager\.com\/gtm\.js\?id=GTM-|gtag\s*\(\s*["']config["']\s*,\s*["'](G-|AW-)|["']Google Gtag Pixel["']\s*:\s*\{|["']Google Analytics["']\s*:\s*\{|google_analytics_4|ga4[_-]?measurement[_-]?id|["']measurement_id["']\s*:\s*["']G-[A-Z0-9]+["']|webPixelsManager[\s\S]{0,6000}google[_-]?(analytics|gtag|ads)|__TREKKIE_SHIM_QUEUE[\s\S]{0,4000}Google/i,
  },
  {
    slug: 'pinterest_tag',
    pattern:
      /s\.pinimg\.com\/ct\/core\.js|pintrk\s*\(\s*["']load["']|["']Pinterest["']\s*:\s*\{|pinterest[_-]?tag[_-]?id|pinterestTagId|webPixelsManager[\s\S]{0,6000}pinterest|__TREKKIE_SHIM_QUEUE[\s\S]{0,4000}Pinterest/i,
  },
];

export function extractHtmlLayers(html) {
  const safeHtml = typeof html === 'string' ? html : '';

  // Layer A: external URLs in <script src>, <link href>, <iframe src>, plus Shopify asyncLoad URLs
  const externalUrls = [];
  const tagAttrRegex = /<(?:script|iframe)\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>|<link\b[^>]*\bhref\s*=\s*["']([^"']+)["'][^>]*>/gi;
  let m;
  while ((m = tagAttrRegex.exec(safeHtml)) !== null) {
    const val = m[1] || m[2];
    if (val) externalUrls.push(val);
  }

  // Layer B: inline <script> contents (scripts without src attribute)
  const inlineScripts = [];
  const scriptRegex = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  while ((m = scriptRegex.exec(safeHtml)) !== null) {
    const attrs = m[1] || '';
    const body = m[2] || '';
    if (!/\bsrc\s*=/i.test(attrs) && body.trim()) {
      inlineScripts.push(body);
      // Extract Shopify asyncLoad embedded URL strings for Layer A coverage
      const asyncBlockMatch = body.match(/asyncLoad[\s\S]{0,4000}/i);
      if (asyncBlockMatch) {
        const embeddedUrls = asyncBlockMatch[0].match(/https?:\\?\/\\?\/[^"'\s,]+/gi) || [];
        for (const u of embeddedUrls) {
          externalUrls.push(u.replace(/\\\//g, '/'));
        }
      }
    }
  }

  // Layer C: DOM markup excluding <script> and <style> contents
  const domOnly = safeHtml
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ');

  return {
    layerAText: externalUrls.join('\n'),
    layerBText: inlineScripts.join('\n'),
    layerCText: domOnly,
  };
}

export function detectShopifyPlatform(headers = {}, html = '') {
  const lowerHeaders = {};
  for (const [k, v] of Object.entries(headers || {})) {
    lowerHeaders[String(k).toLowerCase()] = String(v ?? '');
  }

  const signals = [];
  let directShopIdHeader = false;

  if (lowerHeaders['x-shopid'] || lowerHeaders['x-sorting-hat-shopid']) {
    signals.push('header:x-shopid');
    directShopIdHeader = true;
  }
  if (lowerHeaders['x-shopify-stage']) {
    signals.push('header:x-shopify-stage');
  }
  if (lowerHeaders['powered-by'] && /shopify/i.test(lowerHeaders['powered-by'])) {
    signals.push('header:powered-by-shopify');
  }

  const htmlChecks = [
    ['html:shopifycloud', /cdn\.shopify\.com\/shopifycloud\//i],
    ['html:shopify-shop', /Shopify\.shop\s*=/i],
    ['html:shopify-analytics', /window\.ShopifyAnalytics|ShopifyAnalytics\b/i],
    ['html:digital-wallet', /<meta[^>]+name=["']shopify-digital-wallet["']/i],
    ['html:myshopify', /[a-z0-9-]+\.myshopify\.com/i],
  ];
  for (const [label, pat] of htmlChecks) {
    if (pat.test(html)) {
      signals.push(label);
    }
  }

  const isShopify = directShopIdHeader || signals.length >= 2;
  return { isShopify, signals };
}

export function isPasswordProtectedStore(finalUrl = '', html = '') {
  try {
    const parsed = new URL(finalUrl);
    if (/\/password\/?$/i.test(parsed.pathname)) {
      return true;
    }
  } catch {
    // ignore malformed url
  }
  return /class=["'][^"']*password-page|action=["']\/password["']|id=["']login_form["'][^>]*action=["']\/password["']/i.test(
    html
  );
}

export function isBlockedChallenge(status, headers = {}, html = '') {
  const lowerHeaders = {};
  for (const [k, v] of Object.entries(headers || {})) {
    lowerHeaders[String(k).toLowerCase()] = String(v ?? '');
  }
  if (status === 403) return true;
  if (/challenge/i.test(lowerHeaders['cf-mitigated'] || '')) return true;
  if (
    /challenges\.cloudflare\.com\/turnstile|cf-turnstile|Just a moment\.\.\.|Attention Required!\s*\|\s*Cloudflare/i.test(
      html
    )
  ) {
    return true;
  }
  return false;
}

export function isLikelyHeadlessStorefront(html = '', domText = '') {
  const stripped = domText.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const hasHydrogenMarkers = /__remixContext|shopify-hydrogen|data-hydrogen|__NEXT_DATA__/i.test(html);
  return hasHydrogenMarkers || stripped.length < 300;
}

export function extractCurrencyCode(html = '') {
  const patterns = [
    /Shopify\.currency\s*=\s*\{[^}]*["']active["']\s*:\s*["']([A-Z]{3})["']/,
    /["']currency["']\s*:\s*["']([A-Z]{3})["']/,
    /priceCurrency["']?\s*[:=]\s*["']([A-Z]{3})["']/,
  ];
  for (const pat of patterns) {
    const match = html.match(pat);
    if (match && match[1]) return match[1].toUpperCase();
  }
  return 'USD';
}

export function detectGrowthApps(html = '') {
  const { layerAText, layerBText, layerCText } = extractHtmlLayers(html);
  const detected = [];

  for (const app of APP_FINGERPRINTS) {
    const hitA = app.layerA.test(layerAText);
    const hitB = app.layerB.test(layerBText);
    const hitC = app.layerC.test(layerCText);

    if (hitA || hitB || hitC) {
      const layers = [];
      if (hitA) layers.push('A');
      if (hitB) layers.push('B');
      if (hitC) layers.push('C');
      detected.push({
        slug: app.slug,
        category: app.category,
        confidence: hitA || hitB ? 'high' : 'medium',
        matched_layer: layers.join('+'),
      });
    }
  }

  return { detected, layerAText, layerBText, layerCText };
}

export function detectAdPixels(html = '') {
  const found = [];
  for (const pixel of AD_PIXEL_FINGERPRINTS) {
    if (pixel.pattern.test(html)) {
      found.push(pixel.slug);
    }
  }
  return found;
}
