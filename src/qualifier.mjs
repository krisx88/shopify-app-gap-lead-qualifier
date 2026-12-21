import {
  assertSafeOutboundUrl,
  defaultDnsResolver,
  SsrfBlockedError,
} from './ssrf.mjs';
import {
  ALL_GROWTH_CATEGORIES,
  detectAdPixels,
  detectGrowthApps,
  detectShopifyPlatform,
  extractCurrencyCode,
  isBlockedChallenge,
  isLikelyHeadlessStorefront,
  isPasswordProtectedStore,
} from './fingerprints.mjs';
import { analyzeCatalog, scoreQualifiedStore } from './scorer.mjs';

export const HOME_MAX_BYTES = 1_572_864; // 1.5 MB streaming truncation cap
export const PRODUCTS_MAX_BYTES = 2_097_152; // 2.0 MB streaming truncation cap
export const DEFAULT_TIMEOUT_MS = 8000;
export const MAX_RETRY_AFTER_MS = 5000;
export const MAX_REDIRECTS = 5;

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export function isBillableStatus(status) {
  return status === 'qualified' || status === 'qualified_partial';
}

function parseRetryAfterMs(headerVal) {
  if (!headerVal) return 1000;
  const num = Number(headerVal);
  if (Number.isFinite(num) && num >= 0) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(250, Math.round(num * 1000)));
  }
  const ts = Date.parse(headerVal);
  if (!Number.isNaN(ts)) {
    return Math.min(MAX_RETRY_AFTER_MS, Math.max(250, ts - Date.now()));
  }
  return 1000;
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readResponseWithCap(response, maxBytes, controller) {
  if (!response.body || typeof response.body.getReader !== 'function') {
    const text = await response.text();
    const buf = Buffer.from(text, 'utf8');
    return {
      text: buf.subarray(0, maxBytes).toString('utf8'),
      bytesRead: Math.min(buf.length, maxBytes),
      truncated: buf.length > maxBytes,
    };
  }

  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  let truncated = false;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      const remaining = maxBytes - total;
      if (value.byteLength >= remaining) {
        chunks.push(Buffer.from(value.subarray(0, remaining)));
        total += remaining;
        truncated = true;
        try {
          controller.abort();
        } catch {
          // ignore abort errors
        }
        try {
          await reader.cancel();
        } catch {
          // ignore cancel errors
        }
        break;
      }

      chunks.push(Buffer.from(value));
      total += value.byteLength;
    }
  } catch (err) {
    if (!truncated) {
      throw err;
    }
  }

  return {
    text: Buffer.concat(chunks, total).toString('utf8'),
    bytesRead: total,
    truncated,
  };
}

export async function createProxyHttpFetch(proxyUrl) {
  if (!proxyUrl || typeof proxyUrl !== 'string') {
    return null;
  }
  const { ProxyAgent, fetch: undiciFetch } = await import('undici');
  const dispatcher = new ProxyAgent(proxyUrl);
  return async function proxyHttpFetch(url, opts = {}) {
    return defaultHttpFetch(url, {
      ...opts,
      dispatcher,
      fetchImpl: undiciFetch,
    });
  };
}

export async function defaultHttpFetch(
  url,
  {
    timeoutMs = DEFAULT_TIMEOUT_MS,
    maxBytes = HOME_MAX_BYTES,
    accept = 'text/html,application/xhtml+xml,application/json;q=0.9,*/*;q=0.8',
    resolver = defaultDnsResolver,
    fetchImpl = globalThis.fetch,
    dispatcher = undefined,
  } = {}
) {
  let currentUrl = url;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    await assertSafeOutboundUrl(currentUrl, resolver);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`Timeout after ${timeoutMs}ms`)), timeoutMs);

    let response;
    try {
      const fetchOpts = {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'user-agent': DEFAULT_USER_AGENT,
          accept,
          'accept-language': 'en-US,en;q=0.9',
        },
      };
      if (dispatcher) {
        fetchOpts.dispatcher = dispatcher;
      }
      response = await fetchImpl(currentUrl, fetchOpts);
    } finally {
      clearTimeout(timer);
    }

    const headers = {};
    if (response.headers && typeof response.headers.forEach === 'function') {
      response.headers.forEach((v, k) => {
        headers[k.toLowerCase()] = v;
      });
    } else if (response.headers && typeof response.headers === 'object') {
      for (const [k, v] of Object.entries(response.headers)) {
        headers[k.toLowerCase()] = String(v);
      }
    }

    if (response.status >= 300 && response.status < 400 && headers.location) {
      const nextUrl = new URL(headers.location, currentUrl).toString();
      if (hop === MAX_REDIRECTS) {
        return {
          status: response.status,
          finalUrl: nextUrl,
          headers,
          body: '',
          bytesRead: 0,
          truncated: false,
        };
      }
      // If redirected straight to Shopify /password page, short-circuit after validating target
      try {
        const nextParsed = new URL(nextUrl);
        if (/\/password\/?$/i.test(nextParsed.pathname)) {
          await assertSafeOutboundUrl(nextUrl, resolver);
          return {
            status: 200,
            finalUrl: nextUrl,
            headers,
            body: '<div class="password-page"><form action="/password"></form></div>',
            bytesRead: 64,
            truncated: false,
          };
        }
      } catch (err) {
        if (err instanceof SsrfBlockedError) throw err;
      }
      currentUrl = nextUrl;
      continue;
    }

    const readTimer = setTimeout(() => controller.abort(new Error(`Body read timeout after ${timeoutMs}ms`)), timeoutMs);
    let bodyResult;
    try {
      bodyResult = await readResponseWithCap(response, maxBytes, controller);
    } finally {
      clearTimeout(readTimer);
    }

    return {
      status: response.status,
      finalUrl: response.url || currentUrl,
      headers,
      body: bodyResult.text,
      bytesRead: bodyResult.bytesRead,
      truncated: bodyResult.truncated,
    };
  }

  throw new Error('Exceeded maximum redirect hops');
}

function buildNonQualifiedResult({
  domain,
  normalizedUrl,
  status,
  isShopify = false,
  httpStatus = 0,
  elapsedMs = 0,
  warning = null,
}) {
  const result = {
    domain,
    normalized_url: normalizedUrl,
    status,
    is_shopify: isShopify,
    charged_event: null,
    store_profile: null,
    detected_apps: [],
    missing_categories: [],
    scoring: {
      revenue_leak_score: 0,
      lead_grade: 'D_SKIP',
      breakdown: { store_value: 0, app_gap: 0, maturity_modifier: 0 },
    },
    pitch_angles: [],
    meta: {
      http_status: httpStatus,
      elapsed_ms: elapsedMs,
      checked_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    },
  };
  if (warning) {
    result.warnings = [warning];
  }
  return result;
}

export async function qualifyShopifyStore(
  rawUrl,
  {
    includeCatalogProbe = true,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    useDatacenterProxyFallback = false,
    httpFetch = defaultHttpFetch,
    proxyHttpFetch = null,
    resolver = defaultDnsResolver,
    sleep = defaultSleep,
    onCharge = null,
  } = {}
) {
  const startedAt = Date.now();
  const safeTimeout = Math.max(3000, Math.min(15000, Number(timeoutMs) || DEFAULT_TIMEOUT_MS));

  // Step 1: Pre-flight SSRF & URL validation (zero outbound request on block, zero charge)
  let target;
  try {
    target = await assertSafeOutboundUrl(rawUrl, resolver);
  } catch (err) {
    const elapsedMs = Date.now() - startedAt;
    if (err instanceof SsrfBlockedError) {
      return buildNonQualifiedResult({
        domain: String(rawUrl || '').trim(),
        normalizedUrl: '',
        status: 'invalid_url_blocked',
        isShopify: false,
        httpStatus: 0,
        elapsedMs,
        warning: err.message,
      });
    }
    return buildNonQualifiedResult({
      domain: String(rawUrl || '').trim(),
      normalizedUrl: '',
      status: 'unreachable',
      isShopify: false,
      httpStatus: 0,
      elapsedMs,
      warning: err?.message || 'DNS resolution failed',
    });
  }

  // Step 2: Fetch homepage with 1.5 MB streaming truncation + 429 retry + optional DC proxy fallback on 403
  let homeRes;
  try {
    homeRes = await httpFetch(target.normalizedUrl, {
      timeoutMs: safeTimeout,
      maxBytes: HOME_MAX_BYTES,
      resolver,
    });

    if (homeRes.status === 429) {
      const waitMs = parseRetryAfterMs(homeRes.headers?.['retry-after']);
      await sleep(waitMs);
      homeRes = await httpFetch(target.normalizedUrl, {
        timeoutMs: safeTimeout,
        maxBytes: HOME_MAX_BYTES,
        resolver,
      });
      if (
        homeRes.status === 429 &&
        useDatacenterProxyFallback &&
        typeof proxyHttpFetch === 'function'
      ) {
        homeRes = await proxyHttpFetch(target.normalizedUrl, {
          timeoutMs: safeTimeout,
          maxBytes: HOME_MAX_BYTES,
          resolver,
        });
      }
    } else if (
      isBlockedChallenge(homeRes.status, homeRes.headers, homeRes.body) &&
      useDatacenterProxyFallback &&
      typeof proxyHttpFetch === 'function'
    ) {
      homeRes = await proxyHttpFetch(target.normalizedUrl, {
        timeoutMs: safeTimeout,
        maxBytes: HOME_MAX_BYTES,
        resolver,
      });
    }
  } catch (err) {
    const elapsedMs = Date.now() - startedAt;
    if (err instanceof SsrfBlockedError) {
      return buildNonQualifiedResult({
        domain: target.domain,
        normalizedUrl: target.normalizedUrl,
        status: 'invalid_url_blocked',
        isShopify: false,
        httpStatus: 0,
        elapsedMs,
        warning: err.message,
      });
    }
    return buildNonQualifiedResult({
      domain: target.domain,
      normalizedUrl: target.normalizedUrl,
      status: 'unreachable',
      isShopify: false,
      httpStatus: 0,
      elapsedMs,
      warning: err?.message || 'Network request failed',
    });
  }

  const httpStatus = Number(homeRes.status || 0);
  const finalUrl = homeRes.finalUrl || target.normalizedUrl;
  const homeHtml = String(homeRes.body || '');

  // Step 3: Non-billable HTTP error classifications
  if (httpStatus === 429) {
    return buildNonQualifiedResult({
      domain: target.domain,
      normalizedUrl: target.normalizedUrl,
      status: 'rate_limited_429',
      isShopify: false,
      httpStatus,
      elapsedMs: Date.now() - startedAt,
    });
  }

  if (isBlockedChallenge(httpStatus, homeRes.headers, homeHtml)) {
    return buildNonQualifiedResult({
      domain: target.domain,
      normalizedUrl: target.normalizedUrl,
      status: 'blocked_403',
      isShopify: false,
      httpStatus,
      elapsedMs: Date.now() - startedAt,
    });
  }

  if (httpStatus === 0 || httpStatus >= 500 || (httpStatus >= 400 && httpStatus !== 401)) {
    return buildNonQualifiedResult({
      domain: target.domain,
      normalizedUrl: target.normalizedUrl,
      status: 'unreachable',
      isShopify: false,
      httpStatus,
      elapsedMs: Date.now() - startedAt,
    });
  }

  // Step 4: Password-protected store check (must come before scoring; zero charge)
  const platform = detectShopifyPlatform(homeRes.headers, homeHtml);
  const passwordPage = isPasswordProtectedStore(finalUrl, homeHtml);
  if (passwordPage && (platform.isShopify || /\/password\/?$/i.test(finalUrl))) {
    return buildNonQualifiedResult({
      domain: target.domain,
      normalizedUrl: target.normalizedUrl,
      status: 'password_protected',
      isShopify: true,
      httpStatus,
      elapsedMs: Date.now() - startedAt,
    });
  }

  // Step 5: Non-Shopify fast exit (skip /products.json, zero charge)
  if (!platform.isShopify) {
    return buildNonQualifiedResult({
      domain: target.domain,
      normalizedUrl: target.normalizedUrl,
      status: 'not_shopify',
      isShopify: false,
      httpStatus,
      elapsedMs: Date.now() - startedAt,
    });
  }

  // Step 6: Three-layer OS 2.0 app detection & ad pixels
  const currency = extractCurrencyCode(homeHtml);
  const { detected: detectedApps, layerCText } = detectGrowthApps(homeHtml);
  const adPixels = detectAdPixels(homeHtml);

  // Step 7: Public /products.json?limit=250 catalog probe (2.0 MB cap)
  let productsPayload = null;
  let catalogVisibility = includeCatalogProbe ? 'restricted' : 'restricted';

  if (includeCatalogProbe) {
    let origin = target.normalizedUrl;
    try {
      const parsedFinal = new URL(finalUrl);
      origin = `${parsedFinal.protocol}//${parsedFinal.host}`;
    } catch {
      // keep normalizedUrl
    }
    const productsUrl = `${origin}/products.json?limit=250`;
    try {
      const prodRes = await httpFetch(productsUrl, {
        timeoutMs: safeTimeout,
        maxBytes: PRODUCTS_MAX_BYTES,
        accept: 'application/json,text/plain;q=0.8,*/*;q=0.5',
        resolver,
      });
      if (prodRes.status === 200 && prodRes.body) {
        try {
          const parsed = JSON.parse(prodRes.body);
          if (parsed && Array.isArray(parsed.products)) {
            productsPayload = parsed;
            catalogVisibility = 'public';
          }
        } catch {
          catalogVisibility = 'restricted';
        }
      } else {
        catalogVisibility = 'restricted';
      }
    } catch {
      catalogVisibility = 'restricted';
    }
  }

  const catalog = analyzeCatalog(productsPayload, currency, catalogVisibility);
  const storeProfile = {
    ...catalog,
    ad_pixels: adPixels,
  };

  // Detect SSR / Headless Hydrogen storefront where HTML is minimal & 0 apps detected despite readable catalog
  const warnings = [];
  let status = 'qualified';
  if (
    detectedApps.length === 0 &&
    catalogVisibility === 'public' &&
    isLikelyHeadlessStorefront(homeHtml, layerCText)
  ) {
    status = 'qualified_partial';
    warnings.push('headless_storefront_possible_underdetection');
  }

  const scored = scoreQualifiedStore({
    detectedApps,
    storeProfile,
    isPartial: status === 'qualified_partial',
  });

  // Step 8: Charge 'store-qualified' strictly for qualified / qualified_partial
  const chargedEvent = isBillableStatus(status) ? 'store-qualified' : null;
  if (chargedEvent && typeof onCharge === 'function') {
    await onCharge(chargedEvent, 1);
  }

  const record = {
    domain: target.domain,
    normalized_url: target.normalizedUrl,
    status,
    is_shopify: true,
    charged_event: chargedEvent,
    store_profile: storeProfile,
    detected_apps: detectedApps,
    missing_categories: scored.missing_categories,
    scoring: scored.scoring,
    pitch_angles: scored.pitch_angles,
    meta: {
      http_status: httpStatus,
      elapsed_ms: Date.now() - startedAt,
      checked_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
    },
  };
  if (warnings.length > 0) {
    record.warnings = warnings;
  }

  return record;
}

export function extractInputUrls(input = {}) {
  const seen = new Set();
  const list = [];
  const pushClean = (val) => {
    if (typeof val !== 'string') return;
    const trimmed = val.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      list.push(trimmed);
    }
  };

  if (Array.isArray(input.urls)) {
    for (const u of input.urls) pushClean(u);
  }
  if (Array.isArray(input.startUrls)) {
    for (const entry of input.startUrls) {
      if (typeof entry === 'string') pushClean(entry);
      else if (entry && typeof entry.url === 'string') pushClean(entry.url);
    }
  }
  return list;
}

export async function batchQualifyStores(
  input = {},
  {
    httpFetch = defaultHttpFetch,
    proxyHttpFetch = null,
    resolver = defaultDnsResolver,
    sleep = defaultSleep,
    onCharge = null,
    onRecord = null,
    chargeActorStart = false,
  } = {}
) {
  const urls = extractInputUrls(input);
  const includeCatalogProbe =
    input.includeCatalogProbe !== undefined
      ? Boolean(input.includeCatalogProbe)
      : input.include_catalog_probe !== undefined
        ? Boolean(input.include_catalog_probe)
        : true;
  const timeoutMs = Number(input.timeoutMs ?? input.timeout_ms ?? DEFAULT_TIMEOUT_MS);
  const maxConcurrency = Math.max(1, Math.min(25, Number(input.maxConcurrency ?? 20) || 20));
  const minScoreFilter = Math.max(0, Math.min(100, Number(input.minScoreFilter ?? input.min_score_filter ?? 0) || 0));
  const targetMissingRaw = input.targetMissingCategories ?? input.target_missing_categories ?? [];
  const targetMissing = Array.isArray(targetMissingRaw)
    ? targetMissingRaw.filter((c) => ALL_GROWTH_CATEGORIES.includes(c))
    : [];
  const useDatacenterProxyFallback = Boolean(input.useDatacenterProxyFallback);

  const chargeCounters = { 'actor-start': 0, 'store-qualified': 0 };
  const trackedCharge = async (eventName, count = 1) => {
    chargeCounters[eventName] = (chargeCounters[eventName] || 0) + count;
    if (typeof onCharge === 'function') {
      await onCharge(eventName, count);
    }
  };

  if (chargeActorStart) {
    await trackedCharge('actor-start', 1);
  }

  const allResults = new Array(urls.length);
  let cursor = 0;

  async function worker() {
    while (true) {
      const idx = cursor;
      cursor += 1;
      if (idx >= urls.length) break;
      const res = await qualifyShopifyStore(urls[idx], {
        includeCatalogProbe,
        timeoutMs,
        useDatacenterProxyFallback,
        httpFetch,
        proxyHttpFetch,
        resolver,
        sleep,
        onCharge: trackedCharge,
      });
      allResults[idx] = res;
    }
  }

  const workerCount = Math.min(maxConcurrency, Math.max(1, urls.length));
  await Promise.all(Array.from({ length: workerCount }, () => worker()));

  // Apply optional score and missing-category filters for returned leads
  const filtered = allResults.filter((item) => {
    if (!item) return false;
    if (minScoreFilter > 0 || targetMissing.length > 0) {
      if (!isBillableStatus(item.status)) return false;
      if ((item.scoring?.revenue_leak_score ?? 0) < minScoreFilter) return false;
      if (
        targetMissing.length > 0 &&
        !targetMissing.some((cat) => (item.missing_categories || []).includes(cat))
      ) {
        return false;
      }
    }
    return true;
  });

  // Sort qualified leads descending by Revenue-Leak Score
  filtered.sort((a, b) => {
    const scoreDiff = (b.scoring?.revenue_leak_score ?? 0) - (a.scoring?.revenue_leak_score ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
    return a.domain.localeCompare(b.domain);
  });

  if (typeof onRecord === 'function') {
    for (const rec of filtered) {
      await onRecord(rec);
    }
  }

  const statusCounts = {};
  const gradeCounts = { A_HOT: 0, B_WARM: 0, C_COLD: 0, D_SKIP: 0 };
  for (const r of allResults) {
    if (!r) continue;
    statusCounts[r.status] = (statusCounts[r.status] || 0) + 1;
    const g = r.scoring?.lead_grade || 'D_SKIP';
    gradeCounts[g] = (gradeCounts[g] || 0) + 1;
  }

  return {
    summary: {
      total_input: urls.length,
      returned_count: filtered.length,
      qualified_count: (statusCounts.qualified || 0) + (statusCounts.qualified_partial || 0),
      status_counts: statusCounts,
      grade_counts: gradeCounts,
      charged_events: chargeCounters,
    },
    leads: filtered,
  };
}
