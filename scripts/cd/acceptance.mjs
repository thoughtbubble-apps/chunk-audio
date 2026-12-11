import assert from 'node:assert/strict';
import {appendFile,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from '@playwright/test';
import {previewTarget} from './staging.mjs';
import {selectTarget} from './policy.mjs';
import {validateDirectory} from '../release/artifact.mjs';

export function acceptanceOrigin(t, c) {
  selectTarget(t, c);
  return previewTarget(t).origin;
}

export function validateAccessChallenge(response, origin) {
  const expected = new URL(origin);
  assert.equal(expected.protocol, 'https:');
  assert([302, 401, 403].includes(response.status), 'Unauthenticated preview request must be stopped by Access');
  assert.equal(response.headers.get('x-deployed-sha'), null, 'Access challenge must not disclose the deployed application');
  if (response.status === 302) {
    const location = response.headers.get('location');
    assert(location, 'Access redirect location required');
    const destination = new URL(location, expected);
    assert(destination.protocol === 'https:');
    assert(destination.origin === expected.origin && destination.pathname.startsWith('/cdn-cgi/access/login') || destination.hostname.endsWith('.cloudflareaccess.com'), 'Redirect must remain on the host or Cloudflare Access');
  }
  return {status: response.status, host: expected.hostname, challenged: true};
}

export async function verifyProtectedBoundary(t, c, fetcher = fetch) {
  const origin = acceptanceOrigin(t, c);
  for (const path of ['/', '/__version']) {
    const response = await fetcher(new URL(path, origin), {method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(30000)});
    validateAccessChallenge(response, origin);
  }
  return {origin, sourceSha: c.sourceSha, artifactDigest: c.artifactDigest, accessChallengePassed: true, applicationContentExecuted: false};
}

export async function verifyBrowserBoundary(origin, {browserType = chromium} = {}) {
  const expected = new URL(origin);
  assert.equal(expected.protocol, 'https:');
  const browser = await browserType.launch({headless: true});
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    const firstPartyResponses = [];
    page.on('response', response => {
      try {
        const url = new URL(response.url());
        if (url.origin === expected.origin) firstPartyResponses.push({url, status: response.status()});
      } catch {}
    });
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin === expected.origin || url.hostname.endsWith('.cloudflareaccess.com')) return route.continue();
      return route.abort();
    });
    try { await page.goto(origin, {waitUntil: 'domcontentloaded', timeout: 30000}); } catch {}
    const root = firstPartyResponses.find(item => item.url.pathname === '/');
    assert(root && [302, 401, 403].includes(root.status), 'Browser reached the app instead of an Access challenge');
    assert(!await page.locator('[data-testid="home"]').count(), 'Protected app UI must not load without authentication');
    await context.close();
    return {browserAccessChallengePassed: true, applicationContentExecuted: false};
  } finally {
    await browser.close();
  }
}

async function main() {
  const env = process.env;
  assert(!env.CLOUDFLARE_API_TOKEN && !env.CLOUDFLARE_WORKER_DELIVERY_TOKEN, 'Unauthenticated browser boundary check cannot receive provider credentials');
  const t = JSON.parse(await readFile(new URL('./target.json', import.meta.url)));
  assert(env.RUNNER_TEMP && /^[0-9]+$/.test(env.GITHUB_RUN_ID));
  const work = join(env.RUNNER_TEMP, `worker-cd-${env.GITHUB_RUN_ID}`);
  const c = JSON.parse(await readFile(join(work, 'context.json')));
  await validateDirectory(t, join(work, 'release'), c);
  const boundary = await verifyProtectedBoundary(t, c);
  const browser = await verifyBrowserBoundary(boundary.origin);
  const receipt = {...boundary, ...browser};
  await writeFile(join(work, 'hosted.json'), JSON.stringify(receipt, null, 2) + '\n');
  if (env.GITHUB_STEP_SUMMARY) await appendFile(env.GITHUB_STEP_SUMMARY, `Unauthenticated HTTP and browser checks were stopped by Cloudflare Access at [${boundary.origin}](${boundary.origin}); source \`${c.sourceSha}\`, artifact SHA256 \`${c.artifactDigest}\`. No application code was executed and no Access credential was exposed to the preview. Authenticated application health remains a separate manual validation.\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main().catch(() => {
  console.error('Protected preview boundary acceptance incomplete; no credential was sent and no application code was intentionally executed.');
  process.exitCode = 1;
});
