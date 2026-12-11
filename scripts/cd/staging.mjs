import assert from 'node:assert/strict';

const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);

export function previewTarget(t) {
  const s = t.staging;
  assert(s && s.permanent === true && s.cleanup === false, 'Reviewed permanent preview required');
  assert.equal(s.accountId, t.accountId);
  assert.equal(s.workerName, `${t.service}-preview`, 'Dedicated stable Worker required');
  assert.notEqual(s.workerName, t.productionName);
  assert(typeof s.host === 'string' && /^[a-z0-9.-]+$/.test(s.host));
  assert(typeof s.zoneName === 'string' && /^[a-z0-9.-]+$/.test(s.zoneName));
  assert(s.host.endsWith(`.${s.zoneName}`), 'Preview host must belong to the reviewed zone');
  assert.equal(s.origin, `https://${s.host}`);
  assert(s.access && typeof s.access === 'object' && !Array.isArray(s.access));
  return s;
}

export function stagingTarget(t) {
  const s = previewTarget(t);
  assert.equal(s.provisioned, true, 'Dedicated Access-protected preview is not provisioned');
  assert(/^[a-f0-9]{32}$/.test(s.zoneId), 'Exact preview zone identity required');
  assert(/^[a-f0-9]{32}$/.test(s.domainId), 'Exact Worker custom-domain identity required');
  assert(uuid(s.certificateId), 'Exact preview TLS certificate identity required');
  assert(/^[a-f0-9]{32}$/.test(s.scriptTag), 'Exact preview Worker identity required');
  assert(typeof s.createdOn === 'string' && Number.isFinite(Date.parse(s.createdOn)));
  assert(uuid(s.access.applicationId), 'Exact Access application identity required');
  assert(/^[a-f0-9]{64}$/.test(s.access.policySha256), 'Pinned Access policy readback required');
  return s;
}

export function validateScriptIdentity(t, value) {
  const s = stagingTarget(t);
  assert.equal(value.id, s.workerName);
  const script = value.default_environment?.script;
  assert.equal(script?.id, s.workerName);
  assert.equal(script?.tag, s.scriptTag, 'Preview script replaced');
  assert.equal(script?.created_on, s.createdOn, 'Preview creation identity changed');
  return {scriptTag: s.scriptTag, createdOn: s.createdOn};
}

export function validateDomainIdentity(t, value) {
  const s = stagingTarget(t);
  assert.equal(value.id, s.domainId);
  assert.equal(value.cert_id, s.certificateId);
  assert.equal(value.hostname, s.host);
  assert.equal(value.service, s.workerName);
  assert.equal(value.zone_id, s.zoneId);
  assert.equal(value.zone_name, s.zoneName);
  assert.equal(value.enabled, true, 'Preview custom domain must be enabled');
  assert.equal(value.previews_enabled, false, 'Wildcard preview routing is forbidden');
  return {domainId: s.domainId, certificateId: s.certificateId, host: s.host};
}

export function cleanup(t) {
  previewTarget(t);
  return {deleted: false, reason: 'Permanent preview retained'};
}
