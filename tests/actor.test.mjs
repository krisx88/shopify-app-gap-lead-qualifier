import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  APP_FINGERPRINTS,
  detectAdPixels,
  detectGrowthApps,
  detectShopifyPlatform,
} from '../src/fingerprints.mjs';
import {
  analyzeCatalog,
  scoreQualifiedStore,
} from '../src/scorer.mjs';
import {
  assertSafeOutboundUrl,
  isBlockedIp,
  SsrfBlockedError,
} from '../src/ssrf.mjs';
import {
  batchQualifyStores,
  defaultHttpFetch,
  HOME_MAX_BYTES,
  PRODUCTS_MAX_BYTES,
  qualifyShopifyStore,
} from '../src/qualifier.mjs';
import { createStandbyServer } from '../src/mcp_server.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

const PUBLIC_RESOLVER = async () => ['23.227.38.65'];

function makeShopifyHtml(extra = '') {
  return `<!doctype html>
<html lang="en">
<head>
  <meta name="shopify-digital-wallet" content="/123456/digital_wallets/dialog">
  <script src="https://cdn.shopify.com/shopifycloud/boomerang/shopify-boomerang-1.0.0.min.js"></script>
  <script>
    window.Shopify = { shop: "example-pet-dtc.myshopify.com", currency: { active: "USD" } };
    window.ShopifyAnalytics = { meta: {} };
  </script>
</head>
<body>
  <main class="shopify-section">
    <h1>Example Pet Store</h1>
    <p>Premium organic pet nutrition and wellness supplements delivered across the United States. Shop single bags, bundles, and curated care kits with fast shipping and satisfaction guarantee.</p>
    <p>Trusted by thousands of dog and cat owners looking for vet-formulated daily nutrition and natural ingredients with transparent sourcing.</p>
    ${extra}
  </main>
</body>
</html>`;
}

// 20-App 3-Layer OS 2.0 Fixture Table
const APP_FIXTURES = {
  klaviyo: {
    A: '<script src="https://static.klaviyo.com/onsite/js/klaviyo.js?company_id=ABC"></script>',
    B: '<script>window._learnq = window._learnq || []; klaviyo.push(["identify", {}]);</script>',
    C: '<div class="klaviyo-form-XYZ" data-klaviyo-form="1"></div>',
  },
  omnisend: {
    A: '<script src="https://omnisnippet1.com/inshop/launcher-v2.js"></script><script src="https://cdn.omnisend.com/inshop/launcher.js"></script>',
    B: '<script>window.omnisend = window.omnisend || []; omnisend.push(["accountID", "1"]);</script>',
    C: '<div class="omnisend-dynamic-container" data-omnisend="true"></div>',
  },
  postscript: {
    A: '<script src="https://sdk.postscript.io/sdk.bundle.js"></script>',
    B: '<script>window.__postscript = { postscript_shop_id: "99" };</script>',
    C: '<div class="ps-desktop-popup" data-ps-id="1"></div>',
  },
  attentive: {
    A: '<script src="https://cdn.attn.tv/brand/dtag.js"></script>',
    B: '<script>window.__attentive = { domain: "brand.attn.tv" };</script>',
    C: '<div id="attentive_creative" class="attentive_overlay"></div>',
  },
  recharge: {
    A: '<script src="https://static.rechargecdn.com/assets/js/widget.min.js"></script>',
    B: '<script>window.ReCharge = { rc_widget: true };</script>',
    C: '<div class="rc-container-wrapper" data-rc-widget="1"></div>',
  },
  skio: {
    A: '<script src="https://cdn.skio.com/skio-plan-picker.js"></script>',
    B: '<script>window.skio = { skioPlanPicker: true };</script>',
    C: '<div class="skio-plan-picker" data-skio-group="1"></div>',
  },
  loop_subscriptions: {
    A: '<script src="https://cdn.loopwork.co/loop-widget.js"></script>',
    B: '<script>window.loopWidget = { loopProps: {} };</script>',
    C: '<div id="loop-widget" class="loop-subscription-container"></div>',
  },
  judgeme: {
    A: '<script src="https://cdn.judge.me/assets/installed.js"></script>',
    B: '<script>jdgm.SHOP_DOMAIN = "demo.myshopify.com";</script>',
    C: '<div class="jdgm-widget jdgm-preview-badge" data-jdgm-id="1"></div>',
  },
  yotpo: {
    A: '<script src="https://staticw2.yotpo.com/abc123/widget.js"></script>',
    B: '<script>yotpo.initWidgets();</script>',
    C: '<div class="yotpo-main-widget" data-yotpo-product-id="1"></div>',
  },
  okendo: {
    A: '<script src="https://cdn-static.okendo.io/reviews-widget-plus/js/okendo-reviews.js"></script>',
    B: '<script>window.okeReviews = { okendoSubscriberId: "sub1" };</script>',
    C: '<div data-oke-reviews-widget data-oke-star-rating="true"></div>',
  },
  loox: {
    A: '<script src="https://loox.io/widget/abc/loox.js"></script>',
    B: '<script>window.LOOX = { loox_global_hash: "h1" };</script>',
    C: '<div id="looxReviews" data-loox-product="1"></div>',
  },
  stamped: {
    A: '<script src="https://cdn1.stamped.io/files/widget.min.js"></script>',
    B: '<script>StampedFn.init({ apiKey: "k1" });</script>',
    C: '<div id="stamped-main-widget" data-stamped-id="1"></div>',
  },
  smile_io: {
    A: '<script src="https://js.smile.io/v1/smile-shopify.js"></script>',
    B: '<script>SmileUI.initialize({ channel_key: "ck" });</script>',
    C: '<div class="smile-ui-container" data-smile-launcher="1"></div>',
  },
  loyaltylion: {
    A: '<script src="https://sdk.loyaltylion.net/static/2/loader.js"></script>',
    B: '<script>window.loyaltylion = {}; loyaltylion.init({ token: "t" });</script>',
    C: '<div id="loyaltylion" class="lion-loyalty-widget"></div>',
  },
  gorgias: {
    A: '<script src="https://config.gorgias.chat/gorgias-chat-bundle-loader.js"></script>',
    B: '<script>GorgiasChat.init({ appId: 123 });</script>',
    C: '<div id="gorgias-chat-container"></div>',
  },
  tidio: {
    A: '<script src="https://code.tidio.co/abc123xyz.js"></script>',
    B: '<script>window.tidioIdentify = { email: "" };</script>',
    C: '<div id="tidio-chat" class="tidio-chat-iframe"></div>',
  },
  triple_whale: {
    A: '<script src="https://triplewhale-pixel.b-cdn.net/pixel.js"></script>',
    B: '<script>TriplePixel("init", "store.myshopify.com");</script>',
    C: '<div data-triple-whale="true" class="triple-pixel"></div>',
  },
  rebuy: {
    A: '<script src="https://cdn.rebuyengine.com/onsite/js/rebuy.js?shop=demo.myshopify.com"></script>',
    B: '<script>window.Rebuy = { SmartCart: {} };</script>',
    C: '<div data-rebuy-id="999" class="rebuy-widget"></div>',
  },
  aftership: {
    A: '<script src="https://widgets.aftership.com/track.js"></script>',
    B: '<script>aftership.track({ slug: "ups" });</script>',
    C: '<div class="as-track-button" data-aftership-tracking="1"></div>',
  },
  privy: {
    A: '<script src="https://cdn.privy.io/privy-v2.js"></script>',
    B: '<script>window.Privy = {}; var _d_site = "1234";</script>',
    C: '<div class="privy-popup-content"></div>',
  },
};

test('all 20 core Shopify growth apps are detected across Layer A, Layer B, Layer C and combined A+B+C', () => {
  assert.equal(APP_FINGERPRINTS.length, 20);
  assert.equal(Object.keys(APP_FIXTURES).length, 20);

  for (const app of APP_FINGERPRINTS) {
    const fix = APP_FIXTURES[app.slug];
    assert.ok(fix, `Missing fixture for ${app.slug}`);

    // Layer A only -> high confidence
    const resA = detectGrowthApps(makeShopifyHtml(fix.A)).detected;
    const hitA = resA.find((d) => d.slug === app.slug);
    assert.ok(hitA, `${app.slug} failed Layer A`);
    assert.equal(hitA.matched_layer, 'A');
    assert.equal(hitA.confidence, 'high');

    // Layer B only -> high confidence
    const resB = detectGrowthApps(makeShopifyHtml(fix.B)).detected;
    const hitB = resB.find((d) => d.slug === app.slug);
    assert.ok(hitB, `${app.slug} failed Layer B`);
    assert.equal(hitB.matched_layer, 'B');
    assert.equal(hitB.confidence, 'high');

    // Layer C only -> medium confidence
    const resC = detectGrowthApps(makeShopifyHtml(fix.C)).detected;
    const hitC = resC.find((d) => d.slug === app.slug);
    assert.ok(hitC, `${app.slug} failed Layer C`);
    assert.equal(hitC.matched_layer, 'C');
    assert.equal(hitC.confidence, 'medium');

    // Combined A+B+C
    const resAll = detectGrowthApps(makeShopifyHtml(`${fix.A}\n${fix.B}\n${fix.C}`)).detected;
    const hitAll = resAll.find((d) => d.slug === app.slug);
    assert.ok(hitAll, `${app.slug} failed combined A+B+C`);
    assert.equal(hitAll.matched_layer, 'A+B+C');
    assert.equal(hitAll.confidence, 'high');
  }
});

test('all 4 paid ad pixels are detected across classic tags and OS 2.0 WebPixels/Trekkie/GTM', () => {
  const classicHtml = makeShopifyHtml(`
    <script src="https://connect.facebook.net/en_US/fbevents.js"></script>
    <script>ttq.load('TT123');</script>
    <script src="https://www.googletagmanager.com/gtag/js?id=AW-998877"></script>
    <script src="https://s.pinimg.com/ct/core.js"></script>
  `);
  assert.deepEqual(detectAdPixels(classicHtml), [
    'meta_pixel',
    'tiktok_pixel',
    'google_ads_ga4',
    'pinterest_tag',
  ]);

  const os2Html = makeShopifyHtml(`
    <script>
      window.ShopifyAnalytics = {};
      window.__TREKKIE_SHIM_QUEUE = [];
      var trekkieConfig = {
        "Facebook Pixel": { "pixelIds": ["123456789012345"] },
        "TikTok Pixel": { "pixelId": "TT9988" },
        "Google Gtag Pixel": { "measurement_id": "G-ABC123XYZ" },
        "Pinterest": { "tagId": "2612345678901" }
      };
    </script>
    <script src="https://www.googletagmanager.com/gtm.js?id=GTM-XYZ999"></script>
  `);
  assert.deepEqual(detectAdPixels(os2Html), [
    'meta_pixel',
    'tiktok_pixel',
    'google_ads_ga4',
    'pinterest_tag',
  ]);
});

test('Revenue-Leak Score covers all 6 deterministic scoring boundary cases', () => {
  // Case 1: Exact PRD 2.4 worked example (84 SKUs, median $54, consumable, Meta+GA4, only Loox -> 29 + 43 + 10 = 82 A_HOT)
  const c1 = scoreQualifiedStore({
    detectedApps: [{ slug: 'loox', category: 'reviews_ugc', confidence: 'high', matched_layer: 'A+C' }],
    storeProfile: {
      currency: 'USD',
      sku_count_sample: 84,
      catalog_truncated: false,
      catalog_visibility: 'public',
      median_price_usd: 54.0,
      is_consumable_niche: true,
      ad_pixels: ['meta_pixel', 'google_ads_ga4'],
    },
  });
  assert.equal(c1.scoring.breakdown.store_value, 29);
  assert.equal(c1.scoring.breakdown.app_gap, 43);
  assert.equal(c1.scoring.breakdown.maturity_modifier, 10);
  assert.equal(c1.scoring.revenue_leak_score, 82);
  assert.equal(c1.scoring.lead_grade, 'A_HOT');
  assert.equal(c1.pitch_angles.length, 3);
  assert.match(c1.pitch_angles[0], /Email\/SMS/i);
  assert.match(c1.pitch_angles[1], /Subscription/i);

  // Case 2: Active paid ads with 0 growth apps -> maturity +6, full app_gap 55
  const c2 = scoreQualifiedStore({
    detectedApps: [],
    storeProfile: {
      currency: 'USD',
      sku_count_sample: 160,
      catalog_visibility: 'public',
      median_price_usd: 120.0,
      is_consumable_niche: true,
      ad_pixels: ['meta_pixel'],
    },
  });
  assert.equal(c2.scoring.breakdown.store_value, 35);
  assert.equal(c2.scoring.breakdown.app_gap, 55);
  assert.equal(c2.scoring.breakdown.maturity_modifier, 6);
  assert.equal(c2.scoring.revenue_leak_score, 96);
  assert.equal(c2.scoring.lead_grade, 'A_HOT');

  // Case 3: Zombie / test store (0 ads, 0 apps, 2 SKUs, $10) -> store_value 9 + app_gap 51 + maturity -15 = 45 C_COLD
  const c3 = scoreQualifiedStore({
    detectedApps: [],
    storeProfile: {
      currency: 'USD',
      sku_count_sample: 2,
      catalog_visibility: 'public',
      median_price_usd: 10.0,
      is_consumable_niche: false,
      ad_pixels: [],
    },
  });
  assert.equal(c3.scoring.breakdown.store_value, 9);
  assert.equal(c3.scoring.breakdown.app_gap, 51);
  assert.equal(c3.scoring.breakdown.maturity_modifier, -15);
  assert.equal(c3.scoring.revenue_leak_score, 45);
  assert.equal(c3.scoring.lead_grade, 'C_COLD');

  // Case 4: Restricted /products.json -> conservative V_store = 18
  const c4 = scoreQualifiedStore({
    detectedApps: [{ slug: 'klaviyo', category: 'email_sms', confidence: 'high', matched_layer: 'A' }],
    storeProfile: {
      currency: 'USD',
      sku_count_sample: 0,
      catalog_visibility: 'restricted',
      median_price_usd: null,
      is_consumable_niche: false,
      ad_pixels: ['tiktok_pixel'],
    },
  });
  assert.equal(c4.scoring.breakdown.store_value, 18);
  assert.equal(c4.scoring.breakdown.maturity_modifier, 10);
  assert.equal(c4.scoring.lead_grade, 'B_WARM');

  // Case 5: Saturated enterprise brand (>= 5 of 6 categories installed) -> maturity -5, C_COLD/D_SKIP
  const c5 = scoreQualifiedStore({
    detectedApps: [
      { slug: 'klaviyo', category: 'email_sms' },
      { slug: 'okendo', category: 'reviews_ugc' },
      { slug: 'smile_io', category: 'loyalty' },
      { slug: 'gorgias', category: 'helpdesk' },
      { slug: 'rebuy', category: 'attribution_upsell' },
    ],
    storeProfile: {
      currency: 'USD',
      sku_count_sample: 200,
      catalog_visibility: 'public',
      median_price_usd: 350.0,
      is_consumable_niche: false,
      ad_pixels: ['meta_pixel'],
    },
  });
  assert.equal(c5.scoring.breakdown.store_value, 33); // 18 + 15 (>= $300)
  assert.equal(c5.scoring.breakdown.app_gap, 2); // non-consumable subscriptions only
  assert.equal(c5.scoring.breakdown.maturity_modifier, -5);
  assert.equal(c5.scoring.revenue_leak_score, 30);
  assert.equal(c5.scoring.lead_grade, 'C_COLD');

  // Case 6: FX normalization (GBP -> USD x1.27) + 250-SKU truncation + consumable threshold
  const products250 = Array.from({ length: 250 }, (_, i) => ({
    product_type: i < 50 ? 'Coffee Beans' : 'Merch',
    tags: i < 50 ? ['coffee', 'roast'] : ['mug'],
    variants: [{ price: '0.00' }, { price: '50.00' }],
  }));
  const cat = analyzeCatalog({ products: products250 }, 'GBP', 'public');
  assert.equal(cat.sku_count_sample, 250);
  assert.equal(cat.catalog_truncated, true);
  assert.equal(cat.median_price_usd, 63.5); // 50 * 1.27
  assert.equal(cat.is_consumable_niche, true); // 50/250 = 20% >= 15%
});

test('SSRF firewall blocks private CIDRs, localhost, metadata IP, IPv6 loopback, and DNS rebinding', async () => {
  assert.equal(isBlockedIp('127.0.0.1'), true);
  assert.equal(isBlockedIp('10.20.30.40'), true);
  assert.equal(isBlockedIp('172.16.5.4'), true);
  assert.equal(isBlockedIp('192.168.0.1'), true);
  assert.equal(isBlockedIp('169.254.169.254'), true);
  assert.equal(isBlockedIp('::1'), true);
  assert.equal(isBlockedIp('fe80::1'), true);
  assert.equal(isBlockedIp('::ffff:127.0.0.1'), true);
  assert.equal(isBlockedIp('23.227.38.65'), false);

  const blockedInputs = [
    'file:///etc/passwd',
    'http://localhost/admin',
    'http://127.0.0.1:8080',
    'http://169.254.169.254/latest/meta-data/',
    'http://10.0.0.1/',
    'http://[::1]/',
  ];
  for (const url of blockedInputs) {
    await assert.rejects(() => assertSafeOutboundUrl(url, PUBLIC_RESOLVER), SsrfBlockedError);
  }

  // DNS rebinding returning private IP
  await assert.rejects(
    () => assertSafeOutboundUrl('https://rebind.example.com', async () => ['192.168.1.99']),
    SsrfBlockedError
  );
});

test('all 8 exception and billing scenarios enforce zero-charge on non-billable outcomes', async () => {
  const charges = [];
  const onCharge = async (eventName, count) => charges.push({ eventName, count });
  const noSleep = async () => {};

  // 1. Non-Shopify site -> 0 charge, must NOT request /products.json
  let productsCalledForNonShopify = false;
  const rNonShopify = await qualifyShopifyStore('example.org', {
    resolver: PUBLIC_RESOLVER,
    onCharge,
    httpFetch: async (url) => {
      if (url.includes('/products.json')) productsCalledForNonShopify = true;
      return { status: 200, finalUrl: url, headers: {}, body: '<html><body>WordPress blog</body></html>' };
    },
  });
  assert.equal(rNonShopify.status, 'not_shopify');
  assert.equal(rNonShopify.charged_event, null);
  assert.equal(productsCalledForNonShopify, false);

  // 2. Password-protected Shopify store -> 0 charge, is_shopify = true
  const rPassword = await qualifyShopifyStore('coming-soon.example.com', {
    resolver: PUBLIC_RESOLVER,
    onCharge,
    httpFetch: async () => ({
      status: 200,
      finalUrl: 'https://coming-soon.example.com/password',
      headers: { 'x-shopid': '555' },
      body: '<div class="password-page"><form action="/password"></form></div>',
    }),
  });
  assert.equal(rPassword.status, 'password_protected');
  assert.equal(rPassword.is_shopify, true);
  assert.equal(rPassword.charged_event, null);

  // 3. HTTP 403 / Cloudflare Turnstile -> 0 charge
  const r403 = await qualifyShopifyStore('cf-blocked.example.com', {
    resolver: PUBLIC_RESOLVER,
    onCharge,
    httpFetch: async (url) => ({
      status: 403,
      finalUrl: url,
      headers: { 'cf-mitigated': 'challenge' },
      body: '<html><title>Just a moment...</title><div class="cf-turnstile"></div></html>',
    }),
  });
  assert.equal(r403.status, 'blocked_403');
  assert.equal(r403.charged_event, null);

  // 4. HTTP 429 rate limited (retries once, still 429) -> 0 charge
  let calls429 = 0;
  const r429 = await qualifyShopifyStore('throttled.example.com', {
    resolver: PUBLIC_RESOLVER,
    sleep: noSleep,
    onCharge,
    httpFetch: async (url) => {
      calls429 += 1;
      return { status: 429, finalUrl: url, headers: { 'retry-after': '2' }, body: 'Too Many Requests' };
    },
  });
  assert.equal(calls429, 2);
  assert.equal(r429.status, 'rate_limited_429');
  assert.equal(r429.charged_event, null);

  // 5. Unreachable (network/DNS/503) -> 0 charge
  const rUnreachable = await qualifyShopifyStore('down-site.example.com', {
    resolver: PUBLIC_RESOLVER,
    onCharge,
    httpFetch: async () => {
      throw new Error('ECONNREFUSED');
    },
  });
  assert.equal(rUnreachable.status, 'unreachable');
  assert.equal(rUnreachable.charged_event, null);

  // 6. SSRF / invalid URL -> 0 charge, 0 outbound calls
  let outboundCalledForSsrf = false;
  const rSsrf = await qualifyShopifyStore('http://169.254.169.254/latest/meta-data/', {
    resolver: PUBLIC_RESOLVER,
    onCharge,
    httpFetch: async () => {
      outboundCalledForSsrf = true;
      return { status: 200, finalUrl: '', headers: {}, body: '' };
    },
  });
  assert.equal(rSsrf.status, 'invalid_url_blocked');
  assert.equal(rSsrf.charged_event, null);
  assert.equal(outboundCalledForSsrf, false);

  // Verify ZERO charges emitted across all 6 non-billable scenarios
  assert.equal(charges.length, 0);

  // 7. SSR / Headless Hydrogen store -> qualified_partial + warning + score capped <= 65 B_WARM + CHARGED 1
  const rHeadless = await qualifyShopifyStore('hydrogen-brand.example.com', {
    resolver: PUBLIC_RESOLVER,
    onCharge,
    httpFetch: async (url) => {
      if (url.includes('/products.json')) {
        return {
          status: 200,
          finalUrl: url,
          headers: {},
          body: JSON.stringify({
            products: Array.from({ length: 160 }, () => ({
              product_type: 'Skincare',
              tags: ['serum'],
              variants: [{ price: '120.00' }],
            })),
          }),
        };
      }
      return {
        status: 200,
        finalUrl: url,
        headers: { 'x-shopid': '888' },
        body: '<html><body><div id="root"></div><script>window.__remixContext={};fbq("init","123");</script></body></html>',
      };
    },
  });
  assert.equal(rHeadless.status, 'qualified_partial');
  assert.deepEqual(rHeadless.warnings, ['headless_storefront_possible_underdetection']);
  assert.equal(rHeadless.charged_event, 'store-qualified');
  assert.ok(rHeadless.scoring.revenue_leak_score <= 65, `Expected <= 65, got ${rHeadless.scoring.revenue_leak_score}`);
  assert.equal(rHeadless.scoring.lead_grade, 'B_WARM');
  assert.match(rHeadless.pitch_angles[0], /Headless\/JS-hydrated storefront/i);
  assert.ok(rHeadless.pitch_angles.length <= 3);

  // 8. Qualified Shopify store with /products.json 403 -> conservative V_store=18 + CHARGED 1
  const rRestricted = await qualifyShopifyStore('restricted-json.example.com', {
    resolver: PUBLIC_RESOLVER,
    onCharge,
    httpFetch: async (url) => {
      if (url.includes('/products.json')) {
        return { status: 403, finalUrl: url, headers: {}, body: 'Forbidden' };
      }
      return {
        status: 200,
        finalUrl: url,
        headers: { 'x-shopid': '999' },
        body: makeShopifyHtml(
          '<script src="https://loox.io/widget/abc/loox.js"></script><script src="https://connect.facebook.net/en_US/fbevents.js"></script>'
        ),
      };
    },
  });
  assert.equal(rRestricted.status, 'qualified');
  assert.equal(rRestricted.store_profile.catalog_visibility, 'restricted');
  assert.equal(rRestricted.scoring.breakdown.store_value, 18);
  assert.equal(rRestricted.charged_event, 'store-qualified');

  // Compact JSON token budget check (<= 450 tokens)
  const approxTokens = Math.ceil(JSON.stringify(rRestricted).length / 4);
  assert.ok(approxTokens <= 450, `Expected <= 450 tokens, got ${approxTokens}`);

  // Exactly 2 'store-qualified' charges total across all 8 tests
  assert.deepEqual(charges, [
    { eventName: 'store-qualified', count: 1 },
    { eventName: 'store-qualified', count: 1 },
  ]);
});

test('streaming HTTP cap truncates oversized responses cleanly at maxBytes', async () => {
  assert.equal(HOME_MAX_BYTES, 1_572_864);
  assert.equal(PRODUCTS_MAX_BYTES, 2_097_152);

  let aborted = false;
  const fakeFetch = async (_url, { signal }) => {
    signal.addEventListener('abort', () => {
      aborted = true;
    });
    const chunk = new Uint8Array(1024).fill(65); // 1 KB of 'A'
    let emitted = 0;
    const stream = new ReadableStream({
      pull(controller) {
        if (emitted >= 20) {
          controller.close();
          return;
        }
        emitted += 1;
        controller.enqueue(chunk);
      },
    });
    return new Response(stream, { status: 200, headers: { 'content-type': 'text/html' } });
  };

  const res = await defaultHttpFetch('https://oversized.example.com/', {
    maxBytes: 4096,
    resolver: PUBLIC_RESOLVER,
    fetchImpl: fakeFetch,
  });
  assert.equal(res.bytesRead, 4096);
  assert.equal(res.truncated, true);
  assert.equal(aborted, true);
});

test('Standby HTTP server handles /health and /mcp JSON-RPC 2.0 end-to-end', async () => {
  const mcpCharges = [];
  const fakeHttpFetch = async (url) => {
    if (url.includes('pet-brand.example.com/products.json')) {
      return {
        status: 200,
        finalUrl: url,
        headers: {},
        body: JSON.stringify({
          products: Array.from({ length: 60 }, () => ({
            product_type: 'Pet Supplements',
            tags: ['pet', 'wellness'],
            variants: [{ price: '58.00' }],
          })),
        }),
      };
    }
    if (url.includes('pet-brand.example.com')) {
      return {
        status: 200,
        finalUrl: url,
        headers: { 'x-shopid': '777' },
        body: makeShopifyHtml(
          '<script src="https://loox.io/widget/1/loox.js"></script><script src="https://connect.facebook.net/en_US/fbevents.js"></script>'
        ),
      };
    }
    return {
      status: 200,
      finalUrl: url,
      headers: {},
      body: '<html><body>Static corporate site</body></html>',
    };
  };

  const server = createStandbyServer({
    httpFetch: fakeHttpFetch,
    resolver: PUBLIC_RESOLVER,
    onCharge: async (eventName, count) => mcpCharges.push({ eventName, count }),
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. GET /health
    const healthResp = await fetch(`${baseUrl}/health`);
    assert.equal(healthResp.status, 200);
    const healthJson = await healthResp.json();
    assert.equal(healthJson.status, 'ok');
    assert.equal(healthJson.mcp_endpoint, '/mcp');

    // 2. MCP initialize
    const initResp = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
    });
    const initJson = await initResp.json();
    assert.equal(initJson.result.serverInfo.name, 'shopify-app-gap-lead-qualifier');

    // 3. MCP tools/list
    const listResp = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    });
    const listJson = await listResp.json();
    assert.deepEqual(
      listJson.result.tools.map((t) => t.name),
      ['qualify_shopify_store', 'batch_qualify_shopify_stores']
    );

    // 4. MCP tools/call -> qualify_shopify_store
    const callSingleResp = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'qualify_shopify_store',
          arguments: { url: 'pet-brand.example.com' },
        },
      }),
    });
    const callSingleJson = await callSingleResp.json();
    const singleLead = callSingleJson.result.structuredContent;
    assert.equal(singleLead.status, 'qualified');
    assert.equal(singleLead.scoring.lead_grade, 'A_HOT');
    assert.ok(Math.ceil(JSON.stringify(singleLead).length / 4) <= 450);

    // 5. MCP tools/call -> batch_qualify_shopify_stores (1 valid Shopify + 1 non-Shopify + 1 SSRF)
    const callBatchResp = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'batch_qualify_shopify_stores',
          arguments: {
            urls: ['pet-brand.example.com', 'corp-site.example.org', 'http://127.0.0.1/'],
            min_score_filter: 50,
            target_missing_categories: ['email_sms'],
          },
        },
      }),
    });
    const callBatchJson = await callBatchResp.json();
    const batchOut = callBatchJson.result.structuredContent;
    assert.equal(batchOut.summary.total_input, 3);
    assert.equal(batchOut.summary.qualified_count, 1);
    assert.equal(batchOut.summary.returned_count, 1);
    assert.equal(batchOut.leads[0].domain, 'pet-brand.example.com');
    // Single call charged 1 + Batch call charged 1 = 2 total (0 for non-Shopify and SSRF)
    assert.equal(mcpCharges.length, 2);

    // 6. Invalid JSON -> JSON-RPC -32700
    const badJsonResp = await fetch(`${baseUrl}/mcp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{not-valid-json',
    });
    assert.equal(badJsonResp.status, 400);
    const badJson = await badJsonResp.json();
    assert.equal(badJson.error.code, -32700);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('batchQualifyStores charges actor-start once and sorts qualified leads descending', async () => {
  const events = [];
  const res = await batchQualifyStores(
    {
      startUrls: [{ url: 'https://brand-a.example.com' }, { url: 'https://not-shop.example.org' }],
    },
    {
      chargeActorStart: true,
      resolver: PUBLIC_RESOLVER,
      onCharge: async (eventName, count) => events.push({ eventName, count }),
      httpFetch: async (url) => {
        if (url.includes('brand-a.example.com/products.json')) {
          return { status: 200, finalUrl: url, headers: {}, body: JSON.stringify({ products: [] }) };
        }
        if (url.includes('brand-a.example.com')) {
          return { status: 200, finalUrl: url, headers: { 'x-shopid': '1' }, body: makeShopifyHtml() };
        }
        return { status: 200, finalUrl: url, headers: {}, body: '<html><body>Static</body></html>' };
      },
    }
  );
  assert.equal(res.summary.charged_events['actor-start'], 1);
  assert.equal(res.summary.charged_events['store-qualified'], 1);
  assert.equal(events.length, 2);
});

test('datacenter proxy fallback retries once on 403 and 429 only when enabled', async () => {
  const noSleep = async () => {};
  const shopOkResponse = (url) => ({
    status: 200,
    finalUrl: url,
    headers: { 'x-shopid': '101' },
    body: url.includes('/products.json')
      ? JSON.stringify({ products: [{ product_type: 'Coffee', tags: ['coffee'], variants: [{ price: '28.00' }] }] })
      : makeShopifyHtml('<script src="https://static.klaviyo.com/onsite/js/klaviyo.js"></script>'),
  });

  // 403 -> proxy fallback recovers cleanly
  let proxyCalls403 = 0;
  const r403Recovered = await qualifyShopifyStore('cf-brand.example.com', {
    resolver: PUBLIC_RESOLVER,
    useDatacenterProxyFallback: true,
    httpFetch: async (url) => {
      if (url.includes('/products.json')) return shopOkResponse(url);
      return { status: 403, finalUrl: url, headers: {}, body: 'Forbidden' };
    },
    proxyHttpFetch: async (url) => {
      proxyCalls403 += 1;
      return shopOkResponse(url);
    },
  });
  assert.equal(proxyCalls403, 1);
  assert.equal(r403Recovered.status, 'qualified');

  // 429 -> retries direct once, then falls back to proxy once and recovers
  let directCalls429 = 0;
  let proxyCalls429 = 0;
  const r429Recovered = await qualifyShopifyStore('rl-brand.example.com', {
    resolver: PUBLIC_RESOLVER,
    sleep: noSleep,
    useDatacenterProxyFallback: true,
    httpFetch: async (url) => {
      if (url.includes('/products.json')) return shopOkResponse(url);
      directCalls429 += 1;
      return { status: 429, finalUrl: url, headers: { 'retry-after': '1' }, body: 'Rate limited' };
    },
    proxyHttpFetch: async (url) => {
      proxyCalls429 += 1;
      return shopOkResponse(url);
    },
  });
  assert.equal(directCalls429, 2);
  assert.equal(proxyCalls429, 1);
  assert.equal(r429Recovered.status, 'qualified');

  // Disabled -> proxy never called
  let proxyCallsDisabled = 0;
  const rDisabled = await qualifyShopifyStore('cf-brand.example.com', {
    resolver: PUBLIC_RESOLVER,
    useDatacenterProxyFallback: false,
    httpFetch: async (url) => ({ status: 403, finalUrl: url, headers: {}, body: 'Forbidden' }),
    proxyHttpFetch: async (url) => {
      proxyCallsDisabled += 1;
      return shopOkResponse(url);
    },
  });
  assert.equal(proxyCallsDisabled, 0);
  assert.equal(rDisabled.status, 'blocked_403');
});

test('compliance: zero browser dependencies, apify >= 3.4.2, webServerMcpPath=/mcp, and zero colored emojis', async () => {
  const pkg = JSON.parse(await readFile(path.join(PROJECT_ROOT, 'package.json'), 'utf8'));
  const allDeps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
  for (const forbidden of ['playwright', 'puppeteer', 'selenium', 'selenium-webdriver']) {
    assert.equal(allDeps[forbidden], undefined, `Forbidden dependency found: ${forbidden}`);
  }
  assert.equal(pkg.dependencies.apify, '^3.4.2');
  assert.ok(pkg.dependencies.undici, 'undici must be listed for datacenter proxy fallback');

  const actorJson = JSON.parse(await readFile(path.join(PROJECT_ROOT, '.actor', 'actor.json'), 'utf8'));
  assert.equal(actorJson.usesStandbyMode, true);
  assert.equal(actorJson.webServerMcpPath, '/mcp');

  const readme = await readFile(path.join(PROJECT_ROOT, 'README.md'), 'utf8');
  const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
  assert.equal(emojiRegex.test(readme), false, 'README must contain zero colored emojis');
});
