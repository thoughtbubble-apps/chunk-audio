import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {previewTarget,stagingTarget,validateDomainIdentity} from './staging.mjs';

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])]));
  return value;
}

export function policyDigest(value) {
  return createHash('sha256').update(JSON.stringify(stable(value))).digest('hex');
}

function host(value) {
  assert.equal(typeof value, 'string');
  const url = new URL(value.includes('://') ? value : `https://${value}`);
  assert.equal(url.protocol, 'https:');
  assert.equal(url.username, '');
  assert.equal(url.password, '');
  assert.equal(url.port, '');
  assert(url.pathname === '/' || url.pathname === '');
  assert.equal(url.search, '');
  assert.equal(url.hash, '');
  return url.hostname;
}

function appClaimsHost(app, expected) {
  if (typeof app?.domain === 'string') {
    try { if (host(app.domain) === expected) return true; } catch {}
  }
  return (app?.destinations ?? []).some(destination => {
    try { return host(destination.uri) === expected; } catch { return false; }
  });
}

function accessPolicyShape(app) {
  return {
    id: app.id,
    name: app.name,
    domain: app.domain,
    type: app.type,
    destinations: app.destinations,
    policies: (app.policies ?? []).map(policy => ({
      id: policy.id,
      name: policy.name,
      decision: policy.decision,
      precedence: policy.precedence,
      include: policy.include,
      exclude: policy.exclude ?? [],
      require: policy.require ?? [],
    })),
  };
}

export function accessPolicyDigest(app) {
  return policyDigest(accessPolicyShape(app));
}

function validateApp(s, app) {
  assert.equal(app.id, s.access.applicationId, 'Access application identity is not pinned');
  assert.equal(app.name, s.access.applicationName, 'Access application name changed');
  assert.equal(app.type, 'self_hosted', 'Hostname-specific self-hosted Access app required');
  assert.equal(host(app.domain), s.host, 'Access app domain differs from the canonical preview host');
  assert(Array.isArray(app.destinations) && app.destinations.length === 1, 'Exactly one Access destination required');
  const destination = app.destinations[0];
  assert.equal(destination.type, 'public', 'Only the exact public hostname destination is admitted');
  assert.equal(host(destination.uri), s.host);
  assert.equal(destination.overrides?.length ?? 0, 0, 'Public or bypass destination overrides are forbidden');
  assert(Array.isArray(app.policies) && app.policies.length === 1, 'Exactly one restricted Access policy required');
  const policy = app.policies[0];
  assert.equal(policy.decision, 'allow', 'Only an identity-bound allow policy is accepted');
  assert(Array.isArray(policy.include) && policy.include.length === 1, 'Exactly one identity criterion is required');
  const [criterion] = policy.include;
  const email = criterion?.email?.email;
  assert.equal(Object.keys(criterion ?? {}).length, 1, 'Only one explicit email identity rule is accepted');
  assert(typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Exact email identity required');
  assert.equal((policy.exclude ?? []).length, 0);
  assert.equal((policy.require ?? []).length, 0);
  assert.equal(policy.approval_required ?? false, false);
  assert(/^[a-f0-9-]{36}$/.test(policy.id), 'Exact Access policy identity required');
  const digest = accessPolicyDigest(app);
  assert.equal(digest, s.access.policySha256, 'Access policy differs from pinned canonical readback');
  return digest;
}

export function accessPath(t) {
  previewTarget(t);
  return `/accounts/${t.accountId}/access/apps?per_page=100&page=1`;
}

export function domainsPath(t) {
  const s = previewTarget(t);
  return `/accounts/${t.accountId}/workers/domains?hostname=${encodeURIComponent(s.host)}&service=${encodeURIComponent(s.workerName)}`;
}

export function cloudflareRead(t, env, fetcher = fetch) {
  assert(typeof env.CLOUDFLARE_API_TOKEN === 'string' && env.CLOUDFLARE_API_TOKEN.trim(), 'Explicit CLOUDFLARE_API_TOKEN missing; no OAuth fallback');
  assert(!env.CLOUDFLARE_ACCOUNT_ID || env.CLOUDFLARE_ACCOUNT_ID === t.accountId, 'Account override rejected');
  const allowed = new Set([accessPath(t), domainsPath(t)]);
  return async path => {
    assert(allowed.has(path), 'Cloudflare read outside the exact preview Access/domain resources');
    const response = await fetcher(`https://api.cloudflare.com/client/v4${path}`, {
      method: 'GET',
      headers: {Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}`},
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
    });
    assert(response.ok, `Cloudflare API HTTP ${response.status}`);
    const payload = await response.json();
    assert.equal(payload.success, true, 'Cloudflare preview read failed');
    return payload.result;
  };
}

export async function verifyAccess(t, api) {
  const s = previewTarget(t);
  const apps = await api(accessPath(t));
  assert(Array.isArray(apps), 'Cloudflare Access application list required');
  const matches = apps.filter(app => appClaimsHost(app, s.host));
  assert.equal(matches.length, 1, 'Exactly one exact-host Access app required');
  const app = matches[0];
  const digest = validateApp(s, app);
  return {applicationId: app.id, policySha256: digest, host: s.host};
}

export async function verifyPreviewBoundary(t, api) {
  const access = await verifyAccess(t, api);
  const s = stagingTarget(t);
  const domains = await api(domainsPath(t));
  assert(Array.isArray(domains) && domains.length === 1, 'Exactly one dedicated Worker custom domain required');
  const domain = validateDomainIdentity(t, domains[0]);
  return {access, domain};
}
