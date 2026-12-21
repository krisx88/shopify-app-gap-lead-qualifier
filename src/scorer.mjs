import { ALL_GROWTH_CATEGORIES } from './fingerprints.mjs';

export const FX_TO_USD = {
  USD: 1.0,
  EUR: 1.08,
  GBP: 1.27,
  CAD: 0.72,
  AUD: 0.65,
  JPY: 0.0065,
  NZD: 0.6,
  CHF: 1.12,
  SEK: 0.095,
  DKK: 0.145,
  NOK: 0.092,
  SGD: 0.74,
  HKD: 0.128,
  MXN: 0.055,
  BRL: 0.18,
  INR: 0.012,
};

export const CONSUMABLE_NICHE_REGEX =
  /(coffee|tea|supplement|vitamin|protein|skincare|serum|beauty|cosmetic|pet|dog|cat|food|snack|wellness|nutrition|candle|soap)/i;

function computeMedian(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return sorted[mid];
  }
  return (sorted[mid - 1] + sorted[mid]) / 2;
}

export function analyzeCatalog(productsPayload, currency = 'USD', visibility = 'public') {
  const isoCurrency = String(currency || 'USD').toUpperCase();
  const fx = FX_TO_USD[isoCurrency] ?? 1.0;

  if (visibility !== 'public' || !productsPayload || !Array.isArray(productsPayload.products)) {
    return {
      currency: isoCurrency,
      sku_count_sample: 0,
      catalog_truncated: false,
      catalog_visibility: visibility === 'public' ? 'restricted' : visibility,
      median_price_usd: null,
      is_consumable_niche: false,
    };
  }

  const products = productsPayload.products;
  const skuCountSample = products.length;
  const catalogTruncated = skuCountSample >= 250;
  const firstVariantPricesUsd = [];
  let consumableMatches = 0;

  for (const prod of products) {
    if (!prod || typeof prod !== 'object') continue;

    // First valid positive variant price per product (anti-outlier per PRD 2.3)
    const variants = Array.isArray(prod.variants) ? prod.variants : [];
    for (const variant of variants) {
      const num = Number(variant?.price);
      if (Number.isFinite(num) && num > 0) {
        firstVariantPricesUsd.push(num * fx);
        break;
      }
    }

    const typeText = String(prod.product_type || '');
    const tagsText = Array.isArray(prod.tags) ? prod.tags.join(' ') : String(prod.tags || '');
    if (CONSUMABLE_NICHE_REGEX.test(`${typeText} ${tagsText}`)) {
      consumableMatches += 1;
    }
  }

  const rawMedian = computeMedian(firstVariantPricesUsd);
  const medianPriceUsd = rawMedian === null ? null : Math.round(rawMedian * 100) / 100;
  const isConsumableNiche = skuCountSample > 0 && consumableMatches / skuCountSample >= 0.15;

  return {
    currency: isoCurrency,
    sku_count_sample: skuCountSample,
    catalog_truncated: catalogTruncated,
    catalog_visibility: 'public',
    median_price_usd: medianPriceUsd,
    is_consumable_niche: isConsumableNiche,
  };
}

export function computeStoreValueScore(catalogProfile) {
  if (!catalogProfile || catalogProfile.catalog_visibility !== 'public') {
    return 18;
  }

  const sku = catalogProfile.sku_count_sample ?? 0;
  let skuScore = 0;
  if (sku === 0) skuScore = 0;
  else if (sku <= 9) skuScore = 6;
  else if (sku <= 49) skuScore = 12;
  else if (sku <= 149) skuScore = 16;
  else skuScore = 18;

  const price = catalogProfile.median_price_usd;
  let priceScore = 0;
  if (price === null || price === undefined || price <= 0) priceScore = 0;
  else if (price < 15) priceScore = 3;
  else if (price < 40) priceScore = 8;
  else if (price < 100) priceScore = 13;
  else if (price < 300) priceScore = 17;
  else priceScore = 15;

  return Math.min(35, skuScore + priceScore);
}

export function computeAppGapScore(detectedApps, isConsumableNiche = false) {
  const present = new Set((detectedApps || []).map((a) => a.category));
  const missingCategories = ALL_GROWTH_CATEGORIES.filter((cat) => !present.has(cat));

  let gapScore = 0;
  for (const cat of missingCategories) {
    if (cat === 'email_sms') gapScore += 16;
    else if (cat === 'reviews_ugc') gapScore += 12;
    else if (cat === 'loyalty') gapScore += 9;
    else if (cat === 'attribution_upsell') gapScore += 8;
    else if (cat === 'subscriptions') gapScore += isConsumableNiche ? 6 : 2;
    else if (cat === 'helpdesk') gapScore += 4;
  }

  return {
    gapScore: Math.min(55, gapScore),
    missingCategories,
    installedCategoryCount: present.size,
  };
}

export function computeMaturityModifier({
  adPixels = [],
  detectedApps = [],
  installedCategoryCount = 0,
  skuCountSample = 0,
  catalogVisibility = 'public',
}) {
  const hasAds = adPixels.length >= 1;
  const appCount = detectedApps.length;

  // Saturated enterprise stack (>= 5 of 6 categories installed)
  if (installedCategoryCount >= 5) {
    return -5;
  }

  // Golden target: active paid ads + 1..3 foundational growth apps
  if (hasAds && appCount >= 1 && appCount <= 3) {
    return 10;
  }

  // Active paid ads + 0 growth apps (leaky funnel)
  if (hasAds && appCount === 0) {
    return 6;
  }

  // Zombie / test store penalty
  if (!hasAds && appCount === 0 && catalogVisibility === 'public' && skuCountSample < 5) {
    return -15;
  }

  return 0;
}

export function assignLeadGrade(score, isQualified = true) {
  if (!isQualified) return 'D_SKIP';
  if (score >= 75) return 'A_HOT';
  if (score >= 50) return 'B_WARM';
  if (score >= 25) return 'C_COLD';
  return 'D_SKIP';
}

function formatPixelNames(adPixels) {
  const map = {
    meta_pixel: 'Meta',
    tiktok_pixel: 'TikTok',
    google_ads_ga4: 'Google Ads/GA4',
    pinterest_tag: 'Pinterest',
  };
  return adPixels.map((p) => map[p] || p).join(' & ');
}

export function generatePitchAngles({ missingCategories = [], storeProfile = {} }) {
  const missingSet = new Set(missingCategories);
  const adPixels = storeProfile.ad_pixels || [];
  const sku = storeProfile.sku_count_sample || 0;
  const price = storeProfile.median_price_usd;
  const isConsumable = Boolean(storeProfile.is_consumable_niche);
  const pixelStr = adPixels.length > 0 ? `${formatPixelNames(adPixels)} ads` : 'storefront traffic';
  const scaleBits = [];
  if (sku > 0) scaleBits.push(`${sku} SKUs`);
  if (price !== null && price !== undefined) scaleBits.push(`median $${price}`);
  const scaleTag = scaleBits.length > 0 ? ` (${scaleBits.join(', ')})` : '';

  const priorityOrder = isConsumable
    ? ['email_sms', 'reviews_ugc', 'subscriptions', 'loyalty', 'attribution_upsell', 'helpdesk']
    : ['email_sms', 'reviews_ugc', 'loyalty', 'attribution_upsell', 'helpdesk', 'subscriptions'];

  const hooks = [];
  for (const cat of priorityOrder) {
    if (!missingSet.has(cat)) continue;
    if (cat === 'email_sms') {
      hooks.push(
        `Active ${pixelStr}${scaleTag} with no Email/SMS automation (Klaviyo/Omnisend/Postscript) — high abandoned-cart leakage.`
      );
    } else if (cat === 'reviews_ugc') {
      hooks.push(
        `No UGC/reviews stack (Judge.me/Okendo/Loox/Yotpo) detected${scaleTag} — missing PDP social proof.`
      );
    } else if (cat === 'subscriptions') {
      hooks.push(
        isConsumable
          ? `Consumable catalog detected without Subscription apps (Recharge/Skio/Loop) — missing recurring LTV capture.`
          : `No Subscription engine (Recharge/Skio/Loop) detected for repeat-order retention.`
      );
    } else if (cat === 'loyalty') {
      hooks.push(
        `No Loyalty program (Smile.io/LoyaltyLion) detected despite ${adPixels.length > 0 ? 'paid acquisition' : 'active storefront'}.`
      );
    } else if (cat === 'attribution_upsell') {
      hooks.push(
        `No cart upsell/attribution tool (Rebuy/Triple Whale/AfterShip) detected — AOV and ROAS tracking upside.`
      );
    } else if (cat === 'helpdesk') {
      hooks.push(
        `No integrated helpdesk widget (Gorgias/Tidio) detected — pre-sale chat conversion and WISMO automation gap.`
      );
    }
    if (hooks.length >= 3) break;
  }

  return hooks;
}

export function scoreQualifiedStore({ detectedApps = [], storeProfile = {}, isPartial = false }) {
  const storeValue = computeStoreValueScore(storeProfile);
  const { gapScore, missingCategories, installedCategoryCount } = computeAppGapScore(
    detectedApps,
    Boolean(storeProfile.is_consumable_niche)
  );
  const maturityModifier = computeMaturityModifier({
    adPixels: storeProfile.ad_pixels || [],
    detectedApps,
    installedCategoryCount,
    skuCountSample: storeProfile.sku_count_sample ?? 0,
    catalogVisibility: storeProfile.catalog_visibility || 'public',
  });

  let revenueLeakScore = Math.max(0, Math.min(100, storeValue + gapScore + maturityModifier));
  let leadGrade = assignLeadGrade(revenueLeakScore, true);
  let pitchAngles = generatePitchAngles({ missingCategories, storeProfile });

  if (isPartial) {
    // Cap headless/JS-hydrated storefronts so unverified static gaps never falsely rank #1 A_HOT
    revenueLeakScore = Math.min(65, revenueLeakScore);
    leadGrade = revenueLeakScore >= 50 ? 'B_WARM' : assignLeadGrade(revenueLeakScore, true);
    const headlessNotice =
      'Headless/JS-hydrated storefront detected (0 static HTML apps found) — verify active app stack manually before outbound pitch.';
    pitchAngles = [headlessNotice, ...pitchAngles].slice(0, 3);
  }

  return {
    missing_categories: missingCategories,
    scoring: {
      revenue_leak_score: revenueLeakScore,
      lead_grade: leadGrade,
      breakdown: {
        store_value: storeValue,
        app_gap: gapScore,
        maturity_modifier: maturityModifier,
      },
    },
    pitch_angles: pitchAngles,
  };
}
