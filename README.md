# Shopify App-Gap & Revenue-Leak Lead Qualifier (MCP-First)

Fast, pure-HTTP Shopify storefront auditor built for e-commerce agencies, B2B SaaS outbound teams, and AI sales agents. Qualify domains in real time with Online Store 2.0 three-layer app fingerprinting, catalog scale estimation, deterministic `0-100` Revenue-Leak scoring, and factual outreach hooks — with **zero charge** on non-Shopify, password-protected, blocked, or unreachable domains.

## Why Use This Actor Instead of Static Databases or Browser Scrapers

| Capability | Static Databases (`$250+/mo`) | Headless Browser Scrapers | Shopify App-Gap Qualifier (MCP-First) |
| :--- | :--- | :--- | :--- |
| **Pricing Model** | High monthly subscription wall | Unpredictable Compute Units + residential proxies | Transparent Pay-Per-Event (`$0.004` per valid Shopify store) |
| **OS 2.0 App Detection** | Often stale after app uninstall | Heavy browser runtime | Live 3-layer HTTP inspection (External Scripts + WebPixels/Inline JS + DOM App Embeds) |
| **Dead / Non-Shopify Sites** | Included in static exports | Still burns browser CU | Automatic skip with **`$0` event charge** |
| **AI Agent Compatibility** | CSV exports only | Bloated raw JSON | Compact **`<= 450 tokens`** JSON + native Streamable HTTP `/mcp` Standby server |

## Pay-Per-Event (PPE) Pricing

- **`actor-start`**: `$0.005` per batch run start.
- **`store-qualified`**: `$0.004` per valid Shopify store (`$4.00` per 1,000 qualified stores).
- **Zero-Charge Guarantee**: `store-qualified` is triggered **only** when a store resolves to `qualified` or `qualified_partial`. Domains classified as `not_shopify`, `password_protected`, `blocked_403`, `rate_limited_429`, `unreachable`, or `invalid_url_blocked` incur **$0.00** in store events.

## 20 High-AOV Growth Apps Covered (6 Categories)

Every storefront homepage is analyzed across three independent Online Store 2.0 layers:
- **Layer A**: External `<script src>`, `<link href>`, `<iframe src>`, and Shopify `asyncLoad` URLs (`high` confidence).
- **Layer B**: Inline `<script>` blocks, Web Pixels (`webPixelsManagerAPI`), and global initialization objects (`high` confidence).
- **Layer C**: DOM `id`, `class`, `data-*`, and `shopify-app-block` app embed markers (`medium` confidence).

| Category | Apps Detected | Gap Weight |
| :--- | :--- | ---: |
| `email_sms` | Klaviyo, Omnisend, Postscript, Attentive | `+16` |
| `reviews_ugc` | Judge.me, Yotpo, Okendo, Loox, Stamped.io | `+12` |
| `loyalty` | Smile.io, LoyaltyLion | `+9` |
| `attribution_upsell` | Triple Whale, Rebuy, AfterShip, Privy | `+8` |
| `subscriptions` | Recharge, Skio, Loop Subscriptions | `+6` (consumable) / `+2` (general) |
| `helpdesk` | Gorgias, Tidio | `+4` |

Additionally detects 4 paid acquisition pixels (`meta_pixel`, `tiktok_pixel`, `google_ads_ga4`, `pinterest_tag`) to highlight stores actively buying traffic while leaking revenue downstream.

## Deterministic Revenue-Leak Score (`0-100`)

Computed mathematically in `< 5 ms` per store with zero LLM drift:

`RevenueLeakScore = clamp(0, 100, V_store + G_apps + M_maturity)`

1. **`V_store` (`0-35`)**: Derived from `/products.json?limit=250` SKU count sample (`0-18`) and USD-normalized median product price (`0-17`). If a merchant restricts `/products.json` (`401/403/404`), a conservative baseline of `18` is assigned with `catalog_visibility: "restricted"`.
2. **`G_apps` (`0-55`)**: Weighted sum across missing growth categories. Consumable catalogs (coffee, supplements, skincare, pet care, food, wellness, etc.) receive elevated weight for missing subscription engines.
3. **`M_maturity` (`-15` to `+10`)**:
   - `+10`: Active paid ad pixels (`>= 1`) AND `1-3` foundational apps installed (proven SaaS buyer with clear funnel gaps).
   - `+6`: Active paid ad pixels (`>= 1`) AND `0` growth apps installed.
   - `-15`: Zero ad pixels, zero apps, and `< 5` public SKUs (filters out dormant/test storefronts).
   - `-5`: Saturated stack (`>= 5` of 6 categories already installed).

**Lead Grades**: `A_HOT` (`75-100`), `B_WARM` (`50-74`), `C_COLD` (`25-49`), `D_SKIP` (`0-24` or non-qualified).

## Compact Output Example (`<= 450 tokens`)

```json
{
  "domain": "example-pet-dtc.com",
  "normalized_url": "https://example-pet-dtc.com",
  "status": "qualified",
  "is_shopify": true,
  "charged_event": "store-qualified",
  "store_profile": {
    "currency": "USD",
    "sku_count_sample": 84,
    "catalog_truncated": false,
    "catalog_visibility": "public",
    "median_price_usd": 54,
    "is_consumable_niche": true,
    "ad_pixels": ["meta_pixel", "google_ads_ga4"]
  },
  "detected_apps": [
    { "slug": "loox", "category": "reviews_ugc", "confidence": "high", "matched_layer": "A+C" }
  ],
  "missing_categories": ["email_sms", "subscriptions", "loyalty", "attribution_upsell", "helpdesk"],
  "scoring": {
    "revenue_leak_score": 82,
    "lead_grade": "A_HOT",
    "breakdown": { "store_value": 29, "app_gap": 43, "maturity_modifier": 10 }
  },
  "pitch_angles": [
    "Active Meta & Google Ads/GA4 ads (84 SKUs, median $54) with no Email/SMS automation (Klaviyo/Omnisend/Postscript) — high abandoned-cart leakage.",
    "Consumable catalog detected without Subscription apps (Recharge/Skio/Loop) — missing recurring LTV capture.",
    "No Loyalty program (Smile.io/LoyaltyLion) detected despite paid acquisition."
  ],
  "meta": {
    "http_status": 200,
    "elapsed_ms": 640,
    "checked_at": "2026-12-21T08:00:00Z"
  }
}
```

## Streamable HTTP MCP Integration (Apify Standby)

When deployed in Apify Standby mode, the server exposes:
- `GET /health` — liveness & version check.
- `POST /mcp` — JSON-RPC 2.0 Streamable HTTP endpoint implementing `initialize`, `tools/list`, and `tools/call` for:
  - `qualify_shopify_store` — audit a single store URL in real time.
  - `batch_qualify_shopify_stores` — audit up to 100 store URLs concurrently with optional `min_score_filter` and `target_missing_categories`.

Example MCP client configuration:

```json
{
  "mcpServers": {
    "shopify-app-gap-qualifier": {
      "type": "http",
      "url": "https://<your-actor-standby-url>.apify.actor/mcp",
      "headers": {
        "Authorization": "Bearer <APIFY_API_TOKEN>"
      }
    }
  }
}
```

## Security & Operational Guardrails

- **Pure HTTP Architecture**: Zero Playwright, Puppeteer, or Selenium overhead; runs comfortably in `256 MB` RAM.
- **Streaming Memory Caps**: Homepage responses truncate cleanly at `1.5 MB` and `/products.json` responses truncate at `2.0 MB`.
- **SSRF Firewall**: Pre-flight URL scheme enforcement, DNS resolution, private/loopback/link-local IPv4 & IPv6 CIDR blocking on initial requests and every redirect hop.
- **Graceful Anti-Bot Handling**: Never attempts to bypass CAPTCHA or Cloudflare Turnstile challenges; marks `blocked_403` cleanly with `$0` charge.

## Local Development & Verification

```bash
npm test
node src/main.mjs allbirds.com
node src/main.mjs --standby
```

## Glama MCP Server Listing

[![krisx88/shopify-app-gap-lead-qualifier MCP server](https://glama.ai/mcp/servers/krisx88/shopify-app-gap-lead-qualifier/badges/score.svg)](https://glama.ai/mcp/servers/krisx88/shopify-app-gap-lead-qualifier)

Inspect the hosted server on the [Glama MCP Server Directory](https://glama.ai/mcp/servers/krisx88/shopify-app-gap-lead-qualifier) before installing or connecting your client:

- Browse the server's exposed MCP tools (`qualify_shopify_store` and `batch_qualify_shopify_stores`) and check its quality score.
- Test the server online using [MCP Inspector](https://glama.ai/mcp/inspector).

## Related Tools & Actors

- **[Web Table, Pricing & Lead Extractor (HTTP / MCP Ready)](https://apify.com/pumpkin_energy_1hf/clean-table-lead-extractor)** — Pure-HTTP Apify Actor extracting structured HTML tables (JSON & RFC 4180 CSV), SaaS pricing tiers, Schema.org JSON-LD metadata, and public business contact leads without browser overhead.
- **[2026 Open-Source AI Commercial License & Scraping TCO Calculator](https://stardotclub.com/stack/)** — Free interactive reference for auditing 2026 open-source AI commercial license limits and comparing monthly scraping/workflow costs across Apify Pure-HTTP PPE, Firecrawl, Bright Data, n8n, Make, and Zapier.
- **[20-Store Pure-HTTP Benchmark & MCP Schema Gist](https://gist.github.com/krisx88/e25881f3d54dc166e20a2e42e629cab9)** — Full 20-store real pure-HTTP measurement table (`18/20` parsed, `0.0425 CU/1k` projected), anonymized JSON samples, and MCP tool definitions.
