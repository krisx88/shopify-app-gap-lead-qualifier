import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { batchQualifyStores, createProxyHttpFetch } from './qualifier.mjs';
import { createStandbyServer } from './mcp_server.mjs';

async function loadApifyActor() {
  try {
    const mod = await import('apify');
    return mod.Actor || null;
  } catch {
    return null;
  }
}

function isStandbyMode() {
  return (
    process.env.APIFY_META_ORIGIN === 'STANDBY' ||
    process.env.APIFY_STANDBY_MODE === 'true'
  );
}

function isLocalCliInvocation() {
  return (
    !process.env.APIFY_IS_AT_HOME &&
    !isStandbyMode() &&
    process.argv.length > 2 &&
    !process.argv.includes('--standby')
  );
}

async function resolveDatacenterProxyFetcher(Actor, useDatacenterProxyFallback) {
  if (!useDatacenterProxyFallback) return null;
  if (Actor && typeof Actor.createProxyConfiguration === 'function') {
    try {
      const proxyConfig = await Actor.createProxyConfiguration({ groups: ['DATACENTER'] });
      const proxyUrl = proxyConfig ? await proxyConfig.newUrl() : null;
      if (proxyUrl) {
        return await createProxyHttpFetch(proxyUrl);
      }
    } catch {
      return null;
    }
  }
  const envProxyUrl = process.env.DATACENTER_PROXY_URL || '';
  if (envProxyUrl) {
    return await createProxyHttpFetch(envProxyUrl);
  }
  return null;
}

async function main() {
  // Local CLI mode takes priority when invoked with domain/JSON args outside Apify Cloud
  if (isLocalCliInvocation()) {
    const arg = process.argv[2];
    let input = { urls: [] };
    if (arg && arg.endsWith('.json')) {
      input = JSON.parse(await readFile(arg, 'utf8'));
    } else if (arg) {
      input = { urls: process.argv.slice(2) };
    }
    const proxyHttpFetch = await resolveDatacenterProxyFetcher(null, Boolean(input.useDatacenterProxyFallback));
    const result = await batchQualifyStores(input, { chargeActorStart: false, proxyHttpFetch });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return;
  }

  const Actor = await loadApifyActor();
  const useApify = Boolean(Actor && process.env.APIFY_LOCAL_STORAGE_DIR !== 'DISABLE_APIFY');

  if (useApify) {
    await Actor.init();
  }

  const onCharge = async (eventName, count) => {
    if (useApify && typeof Actor.charge === 'function') {
      await Actor.charge({ eventName, count });
    }
  };

  if (isStandbyMode() || process.argv.includes('--standby')) {
    const port = Number(
      process.env.ACTOR_STANDBY_PORT ||
        process.env.ACTOR_WEB_SERVER_PORT ||
        process.env.APIFY_CONTAINER_PORT ||
        8080
    );
    const server = createStandbyServer({ onCharge });
    await new Promise((resolve) => server.listen(port, '0.0.0.0', resolve));
    console.log(`[shopify-app-gap] Standby MCP server listening on http://0.0.0.0:${port} (/health, /mcp)`);
    return;
  }

  if (useApify) {
    const input = (await Actor.getInput()) || {};
    const proxyHttpFetch = await resolveDatacenterProxyFetcher(Actor, Boolean(input.useDatacenterProxyFallback));
    const result = await batchQualifyStores(input, {
      chargeActorStart: true,
      onCharge,
      proxyHttpFetch,
      onRecord: async (record) => {
        await Actor.pushData(record);
      },
    });
    await Actor.setValue('RUN_SUMMARY', result.summary);
    await Actor.exit();
    return;
  }

  const result = await batchQualifyStores({ urls: [] }, { chargeActorStart: false });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

const isMainModule =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMainModule) {
  main().catch((err) => {
    console.error(err);
    process.exitCode = 1;
  });
}
