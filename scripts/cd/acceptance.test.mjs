import {test} from 'node:test';
import assert from 'node:assert/strict';
import {target,facts} from './fixtures.mjs';
import {authorize} from './policy.mjs';
import {acceptanceOrigin,validateAccessChallenge,verifyProtectedBoundary} from './acceptance.mjs';

const context=authorize(target,facts());

test('browser and HTTP acceptance target only the fixed canonical hostname',()=>{
  assert.equal(acceptanceOrigin(target,context),'https://preview.fixture.example');
  for(const change of [
    {...context,workerName:'fixture-pr-7'},
    {...context,previewOrigin:'https://foreign.example'},
  ])assert.throws(()=>acceptanceOrigin(target,change));
});

test('unauthenticated HTTP acceptance requires an Access challenge and never exposes app headers',()=>{
  const origin='https://preview.fixture.example';
  const challenge=new Response('',{status:302,headers:{location:'https://fixture.cloudflareaccess.com/cdn-cgi/access/login/fixture'}});
  assert.deepEqual(validateAccessChallenge(challenge,origin),{status:302,host:'preview.fixture.example',challenged:true});
  for(const response of [
    new Response('public',{status:200,headers:{'x-deployed-sha':'a'.repeat(40)}}),
    new Response('',{status:302,headers:{location:'https://foreign.invalid/login'}}),
    new Response('',{status:403,headers:{'x-deployed-sha':'a'.repeat(40)}}),
  ])assert.throws(()=>validateAccessChallenge(response,origin));
});

test('root and readiness routes are both stopped before Worker code without sending identity',async()=>{
  const requests=[];
  const result=await verifyProtectedBoundary(target,context,async(url,options)=>{
    requests.push({url:String(url),options});
    return new Response('',{status:302,headers:{location:'https://fixture.cloudflareaccess.com/cdn-cgi/access/login/fixture'}});
  });
  assert.deepEqual(requests.map(item=>new URL(item.url).pathname),['/','/__version']);
  assert(requests.every(item=>item.options.redirect==='manual'&&item.options.method==='GET'));
  assert.equal(result.applicationContentExecuted,false);
  assert.equal(result.accessChallengePassed,true);
});
