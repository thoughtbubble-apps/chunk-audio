import assert from 'node:assert/strict';
import {previewTarget} from './staging.mjs';
import {identity} from '../release/artifact.mjs';

const sha = value => assert(typeof value === 'string' && /^[a-f0-9]{40}$/.test(value), 'Full SHA required');
const branch = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._/-]*$/.test(value) && !value.includes('..');

export function productionTarget(t) {
  assert.equal(t.productionEnabled, true, 'Production is disabled; existing target must be separately reconciled');
  return t.productionName;
}

export function selectTarget(t, c) {
  const s = previewTarget(t);
  assert(Number.isSafeInteger(c.sourcePrNumber) && c.sourcePrNumber > 0, 'Actual same-repository source PR required');
  assert(branch(c.sourceHeadRef), 'Reviewed source branch required');
  assert(branch(c.sourceBaseRef), 'Reviewed source base branch required');
  const bases = t.sourceAdmissions?.[c.sourceHeadRef];
  assert(Array.isArray(bases) && bases.includes(c.sourceBaseRef), 'Source branch/base pair is not admitted');
  assert.equal(c.workerName, s.workerName, 'Only the dedicated stable preview Worker is allowed');
  assert.equal(c.previewOrigin, s.origin, 'Only the dedicated canonical preview host is allowed');
  return {workerName: s.workerName, origin: s.origin, host: s.host};
}

function sameRepository(t, repo) {
  assert.equal(repo?.id, t.repositoryId);
  assert.equal(repo?.full_name, t.repository);
  assert.equal(repo?.private, t.repositoryPrivate ?? false);
  assert.equal(repo?.owner?.id, t.ownerId);
}

function sameRefRepository(t, ref) {
  assert.equal(ref?.repo?.id, t.repositoryId);
  if (ref.repo.owner) assert.equal(ref.repo.owner.id, t.ownerId);
  if (ref.repo.private !== undefined) assert.equal(ref.repo.private, t.repositoryPrivate ?? false);
}

export function authorize(t, f) {
  const {event, repository, run, pr, baseSha, controllerSha, defaultSha} = f;
  sameRepository(t, event.repository);
  sameRepository(t, repository);
  sameRepository(t, run.repository);
  sameRepository(t, run.head_repository);
  sameRepository(t, event.workflow_run.head_repository);
  assert.equal(event.action, 'completed');
  for (const key of ['id', 'run_attempt', 'workflow_id', 'head_sha', 'head_branch', 'event', 'status', 'conclusion']) {
    assert.equal(event.workflow_run[key], run[key], `Workflow event ${key} differs from API run`);
  }
  assert(Number.isSafeInteger(run.id) && run.id > 0);
  assert(Number.isSafeInteger(run.run_attempt) && run.run_attempt > 0);
  assert.equal(run.workflow_id, t.workflowId);
  assert.equal(run.path, t.workflowPath);
  assert.equal(run.name, t.workflowName);
  assert.equal(run.status, 'completed');
  assert.equal(run.conclusion, 'success');
  assert.equal(run.event, 'pull_request', 'Publisher accepts successful PR runs only; no push/production deployment');
  sha(run.head_sha);
  sha(controllerSha);
  sha(defaultSha);
  sha(baseSha);
  assert.equal(controllerSha, defaultSha, 'Controller must be the current default branch');
  sha(f.sourceWorkflowBlob);
  sha(f.controllerWorkflowBlob);
  assert.equal(f.sourceWorkflowBlob, f.controllerWorkflowBlob, 'PR-controlled source workflow rejected');

  assert.equal(run.pull_requests.length, 1, 'Unique source PR association required');
  const rp = run.pull_requests[0];
  assert.equal(pr.number, rp.number);
  assert.equal(pr.state, 'open');
  sameRefRepository(t, rp.head);
  sameRefRepository(t, rp.base);
  sameRefRepository(t, pr.head);
  sameRefRepository(t, pr.base);
  assert.equal(pr.base.ref, rp.base.ref);
  assert.equal(pr.base.sha, rp.base.sha);
  assert.equal(pr.base.sha, baseSha, 'Source base changed since the tested run');
  assert.equal(pr.head.sha, run.head_sha, 'Source head differs from tested run head');
  assert.equal(rp.head.sha, run.head_sha, 'Run PR head differs from tested run head');
  assert.equal(pr.head.ref, rp.head.ref);
  assert.equal(pr.head.ref, run.head_branch);
  const route = selectTarget(t, {
    sourcePrNumber: pr.number,
    sourceHeadRef: pr.head.ref,
    sourceBaseRef: pr.base.ref,
    workerName: previewTarget(t).workerName,
    previewOrigin: previewTarget(t).origin,
  });

  const artifact = f.artifact;
  assert(Number.isSafeInteger(artifact.id) && artifact.id > 0);
  assert.equal(artifact.name, `worker-${run.head_sha}-${run.id}-${run.run_attempt}`);
  assert.equal(artifact.expired, false);
  assert(Number.isSafeInteger(artifact.size_in_bytes) && artifact.size_in_bytes > 0 && artifact.size_in_bytes <= 512 * 1024 ** 2);
  assert(/^sha256:[a-f0-9]{64}$/.test(artifact.digest));
  assert.equal(artifact.workflow_run.id, run.id);
  assert.equal(artifact.workflow_run.repository_id, t.repositoryId);
  assert.equal(artifact.workflow_run.head_repository_id, t.repositoryId);
  assert.equal(artifact.workflow_run.head_sha, run.head_sha);

  const c = {
    sourceSha: run.head_sha,
    runId: run.id,
    attempt: run.run_attempt,
    prNumber: pr.number,
    sourcePrNumber: pr.number,
    sourceHeadRef: pr.head.ref,
    sourceBaseRef: pr.base.ref,
    baseSha,
    controllerSha,
    kind: run.event,
    artifactId: artifact.id,
    artifactDigest: artifact.digest.slice(7),
    workerName: route.workerName,
    previewOrigin: route.origin,
  };
  identity(c);
  return c;
}
