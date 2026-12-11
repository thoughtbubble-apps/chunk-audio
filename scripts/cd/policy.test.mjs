import {test} from 'node:test';
import assert from 'node:assert/strict';
import {target,facts} from './fixtures.mjs';
import {authorize,productionTarget,selectTarget} from './policy.mjs';

test('successful exact same-repository PR runs select one canonical preview independent of PR number',()=>{
  const f=facts();
  const context=authorize(target,f);
  assert.equal(context.workerName,'fixture-preview');
  assert.equal(context.previewOrigin,'https://preview.fixture.example');
  assert.equal(context.sourcePrNumber,7);
  assert.equal(context.sourceHeadRef,'codex/cloudflare-delivery');
  assert.equal(context.sourceBaseRef,'master');
  assert.equal(selectTarget(target,context).workerName,'fixture-preview');
  const stacked=facts();
  stacked.pr.number=8;
  stacked.pr.head.ref='codex/trusted-worker-delivery-source';
  stacked.pr.base.ref='codex/cloudflare-delivery';
  stacked.run.head_branch=stacked.pr.head.ref;
  stacked.run.pull_requests=[structuredClone(stacked.pr)];
  stacked.baseSha=stacked.pr.base.sha;
  stacked.event.workflow_run=structuredClone(stacked.run);
  assert.equal(authorize(target,stacked).workerName,'fixture-preview');
});

test('stale, forked, privileged, mismatched or ambiguous source provenance fails closed',()=>{
  for(const mutate of [
    f=>f.repository.id=9,
    f=>f.repository.private=true,
    f=>f.repository.owner.id=9,
    f=>f.run.workflow_id=9,
    f=>f.run.conclusion='failure',
    f=>f.run.run_attempt=2,
    f=>f.pr.head.repo.id=9,
    f=>f.pr.base.repo.id=9,
    f=>f.pr.state='closed',
    f=>f.pr.head.sha='c'.repeat(40),
    f=>f.pr.base.sha='c'.repeat(40),
    f=>f.pr.base.ref='main',
    f=>f.defaultSha='c'.repeat(40),
    f=>f.sourceWorkflowBlob='c'.repeat(40),
    f=>f.controllerWorkflowBlob='c'.repeat(40),
    f=>f.artifact.digest='bad',
    f=>f.artifact.name='wrong',
    f=>f.artifact.expired=true,
    f=>f.artifact.workflow_run.head_sha='c'.repeat(40),
    f=>f.run.event='pull_request_target',
    f=>f.run.pull_requests=[],
  ]){
    const f=facts();mutate(f);assert.throws(()=>authorize(target,f));
  }
  const push=facts();push.run.event='push';push.run.head_sha=push.defaultSha;push.run.head_branch='master';push.run.pull_requests=[];push.artifact.name=`worker-${push.defaultSha}-4-1`;push.artifact.workflow_run.head_sha=push.defaultSha;push.event.workflow_run=structuredClone(push.run);
  assert.throws(()=>authorize(target,push));
  assert.throws(()=>productionTarget(target));
});

test('PR metadata may omit owner/private fields on run-associated refs but not on the PR snapshot',()=>{
  const f=facts();
  for(const ref of [f.run.pull_requests[0].head,f.run.pull_requests[0].base])ref.repo={id:target.repositoryId,name:'fixture',url:'https://api.github.com/repos/org/fixture'};
  f.event.workflow_run=structuredClone(f.run);
  assert.equal(authorize(target,f).sourcePrNumber,7);
  f.pr.head.repo={...f.pr.head.repo,private:true};
  assert.throws(()=>authorize(target,f));
});
