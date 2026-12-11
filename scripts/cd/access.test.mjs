import {test} from 'node:test';
import assert from 'node:assert/strict';
import {target as base} from './fixtures.mjs';
import {accessPath,accessPolicyDigest,cloudflareRead,domainsPath,verifyAccess,verifyPreviewBoundary} from './access.mjs';

const t=structuredClone(base);
function app(){return {id:t.staging.access.applicationId,name:t.staging.access.applicationName,type:'self_hosted',domain:t.staging.host,destinations:[{type:'public',uri:t.staging.host,overrides:[]}],policies:[{id:'44444444-4444-4444-4444-444444444444',name:'preview identity',decision:'allow',precedence:1,include:[{email:{email:'fixture@example.test'}}],exclude:[],require:[]}]}}
const expected=app();
t.staging.access.policySha256=accessPolicyDigest(expected);
function domain(){return {id:t.staging.domainId,cert_id:t.staging.certificateId,hostname:t.staging.host,service:t.staging.workerName,zone_id:t.staging.zoneId,zone_name:t.staging.zoneName,enabled:true,previews_enabled:false}}

test('Access preflight accepts one exact-host app with one explicit identity-bound policy',async()=>{
  const calls=[];
  const result=await verifyAccess(t,async path=>{calls.push(path);assert.equal(path,accessPath(t));return [expected]});
  assert.deepEqual(calls,[accessPath(t)]);
  assert.equal(result.applicationId,t.staging.access.applicationId);
  assert.equal(result.policySha256,t.staging.access.policySha256);
  assert.equal(JSON.stringify(result).includes('fixture@example.test'),false);
});

test('Access refuses missing/duplicate/broad or mismatched apps and policies',async()=>{
  await assert.rejects(verifyAccess(t,async()=>[]));
  await assert.rejects(verifyAccess(t,async()=>[expected,expected]));
  for(const mutate of [
    value=>value.domain='*.fixture.example',
    value=>value.destinations[0].uri='other.fixture.example',
    value=>value.destinations[0].overrides=[{behavior:'public',path_pattern:'/*'}],
    value=>value.policies[0].decision='bypass',
    value=>value.policies[0].include=[{everyone:{}}],
    value=>value.policies[0].include.push({email:{email:'other@example.test'}}),
    value=>value.policies.push({...value.policies[0],decision:'deny'}),
    value=>value.policies[0].exclude=[{everyone:{}}],
    value=>value.id='55555555-5555-5555-5555-555555555555',
  ]){const bad=structuredClone(expected);mutate(bad);await assert.rejects(verifyAccess(t,async()=>[bad]))}
});

test('Access is checked before any Worker-domain lookup and custom domain disables wildcard previews',async()=>{
  const paths=[];
  const result=await verifyPreviewBoundary(t,async path=>{paths.push(path);return path===accessPath(t)?[expected]:[domain()]});
  assert.deepEqual(paths,[accessPath(t),domainsPath(t)]);
  assert.equal(result.domain.domainId,t.staging.domainId);
  const bad=domain();bad.previews_enabled=true;
  await assert.rejects(verifyPreviewBoundary(t,async path=>path===accessPath(t)?[expected]:[bad]));
});

test('Cloudflare read client is fixed to account-scoped Access and custom-domain GETs only',async()=>{
  const calls=[];const read=cloudflareRead(t,{CLOUDFLARE_API_TOKEN:'local-test-token'},async(url,options)=>{calls.push({url,options});return Response.json({success:true,result:[]})});
  await read(accessPath(t));
  await read(domainsPath(t));
  assert(calls.every(call=>call.options.method==='GET'&&call.options.redirect==='error'&&new URL(call.url).hostname==='api.cloudflare.com'));
  await assert.rejects(read('/accounts/foreign/access/apps'));
  assert.equal(calls.length,2);
  assert.throws(()=>cloudflareRead(t,{}));
});
