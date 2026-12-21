import http from 'node:http';
import {
  batchQualifyStores,
  defaultHttpFetch,
  qualifyShopifyStore,
} from './qualifier.mjs';
import { defaultDnsResolver } from './ssrf.mjs';

export const MCP_PROTOCOL_VERSION = '2025-03-26';

export const MCP_TOOLS = [
  {
    name: 'qualify_shopify_store',
    description:
      'Real-time HTTP audit of a single Shopify store URL. Detects 20 high-AOV growth apps across OS 2.0 layers, estimates SKU/price scale, computes a deterministic 0-100 Revenue-Leak Score, and returns ready-to-use sales pitch hooks. Zero charge on non-Shopify or dead sites.',
    inputSchema: {
      type: 'object',
      required: ['url'],
      properties: {
        url: {
          type: 'string',
          description: 'Store domain or URL, e.g. allbirds.com or https://example.com',
        },
        include_catalog_probe: { type: 'boolean', default: true },
        timeout_ms: { type: 'integer', minimum: 3000, maximum: 15000, default: 8000 },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'batch_qualify_shopify_stores',
    description:
      'Batch qualify up to 100 store URLs in a single MCP call using pure HTTP concurrency. Returns sorted leads by Revenue-Leak Score descending plus batch summary stats.',
    inputSchema: {
      type: 'object',
      required: ['urls'],
      properties: {
        urls: {
          type: 'array',
          minItems: 1,
          maxItems: 100,
          items: { type: 'string' },
        },
        min_score_filter: { type: 'integer', minimum: 0, maximum: 100, default: 0 },
        target_missing_categories: {
          type: 'array',
          items: {
            type: 'string',
            enum: [
              'email_sms',
              'subscriptions',
              'reviews_ugc',
              'loyalty',
              'helpdesk',
              'attribution_upsell',
            ],
          },
        },
      },
      additionalProperties: false,
    },
  },
];

function jsonRpcResult(id, result) {
  return { jsonrpc: '2.0', id, result };
}

function jsonRpcError(id, code, message, data = undefined) {
  const err = { code, message };
  if (data !== undefined) err.data = data;
  return { jsonrpc: '2.0', id: id ?? null, error: err };
}

export async function handleMcpJsonRpc(
  payload,
  {
    httpFetch = defaultHttpFetch,
    resolver = defaultDnsResolver,
    onCharge = null,
    sleep = undefined,
  } = {}
) {
  if (!payload || typeof payload !== 'object' || payload.jsonrpc !== '2.0' || typeof payload.method !== 'string') {
    return {
      statusCode: 400,
      body: jsonRpcError(payload?.id ?? null, -32600, 'Invalid JSON-RPC 2.0 request'),
    };
  }

  const { id, method, params } = payload;

  if (method === 'notifications/initialized') {
    return { statusCode: 202, body: null };
  }

  if (method === 'ping') {
    return { statusCode: 200, body: jsonRpcResult(id, {}) };
  }

  if (method === 'initialize') {
    return {
      statusCode: 200,
      body: jsonRpcResult(id, {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {
          tools: { listChanged: false },
        },
        serverInfo: {
          name: 'shopify-app-gap-lead-qualifier',
          version: '1.0.0',
        },
      }),
    };
  }

  if (method === 'tools/list') {
    return {
      statusCode: 200,
      body: jsonRpcResult(id, { tools: MCP_TOOLS }),
    };
  }

  if (method === 'tools/call') {
    const toolName = params?.name;
    const args = params?.arguments || {};

    if (toolName === 'qualify_shopify_store') {
      if (typeof args.url !== 'string' || !args.url.trim()) {
        return {
          statusCode: 200,
          body: jsonRpcError(id, -32602, 'Invalid params: "url" must be a non-empty string'),
        };
      }
      const opts = {
        includeCatalogProbe: args.include_catalog_probe !== false,
        timeoutMs: args.timeout_ms ?? 8000,
        httpFetch,
        resolver,
        onCharge,
      };
      if (sleep) opts.sleep = sleep;
      const result = await qualifyShopifyStore(args.url, opts);
      return {
        statusCode: 200,
        body: jsonRpcResult(id, {
          content: [{ type: 'text', text: JSON.stringify(result) }],
          structuredContent: result,
          isError: false,
        }),
      };
    }

    if (toolName === 'batch_qualify_shopify_stores') {
      if (!Array.isArray(args.urls) || args.urls.length === 0 || args.urls.length > 100) {
        return {
          statusCode: 200,
          body: jsonRpcError(id, -32602, 'Invalid params: "urls" must be an array of 1 to 100 store URLs'),
        };
      }
      const opts = {
        httpFetch,
        resolver,
        onCharge,
        chargeActorStart: false,
      };
      if (sleep) opts.sleep = sleep;
      const batch = await batchQualifyStores(
        {
          urls: args.urls,
          min_score_filter: args.min_score_filter ?? 0,
          target_missing_categories: args.target_missing_categories ?? [],
        },
        opts
      );
      return {
        statusCode: 200,
        body: jsonRpcResult(id, {
          content: [{ type: 'text', text: JSON.stringify(batch) }],
          structuredContent: batch,
          isError: false,
        }),
      };
    }

    return {
      statusCode: 200,
      body: jsonRpcError(id, -32601, `Unknown tool: ${String(toolName)}`),
    };
  }

  return {
    statusCode: 200,
    body: jsonRpcError(id, -32601, `Method not found: ${method}`),
  };
}

function readRequestBody(req, maxBytes = 1_048_576) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Request body exceeds 1 MB limit'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export function createStandbyServer({
  httpFetch = defaultHttpFetch,
  resolver = defaultDnsResolver,
  onCharge = null,
  sleep = undefined,
} = {}) {
  return http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0];

    // CORS headers for MCP clients / Inspector
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Mcp-Session-Id');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === 'GET' && (urlPath === '/health' || urlPath === '/')) {
      const payload = {
        status: 'ok',
        mode: 'standby',
        service: 'shopify-app-gap-lead-qualifier',
        version: '1.0.0',
        mcp_endpoint: '/mcp',
        protocol_version: MCP_PROTOCOL_VERSION,
      };
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(payload));
      return;
    }

    if (urlPath === '/mcp' && req.method === 'POST') {
      let raw;
      try {
        raw = await readRequestBody(req);
      } catch (err) {
        res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(jsonRpcError(null, -32700, err.message)));
        return;
      }

      let parsed;
      try {
        parsed = JSON.parse(raw);
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(jsonRpcError(null, -32700, 'Parse error: invalid JSON')));
        return;
      }

      try {
        const rpcResp = await handleMcpJsonRpc(parsed, { httpFetch, resolver, onCharge, sleep });
        if (rpcResp.body === null) {
          res.writeHead(rpcResp.statusCode);
          res.end();
          return;
        }
        res.writeHead(rpcResp.statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(rpcResp.body));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(jsonRpcError(parsed?.id ?? null, -32603, err?.message || 'Internal error')));
      }
      return;
    }

    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Not found', endpoints: ['GET /health', 'POST /mcp'] }));
  });
}
