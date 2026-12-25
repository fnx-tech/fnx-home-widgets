import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

const load = (name) => parse(readFileSync(join(import.meta.dirname, '..', '.github', 'workflows', name), 'utf8'));
const runs = (job) => (job.steps ?? []).map((step) => step.run ?? '').join('\n');
const uses = (job) => (job.steps ?? []).filter((step) => step.uses).map((step) => `${step.uses} ${JSON.stringify(step.with ?? {})}`);

describe('pull request checks workflow', () => {
  const workflow = load('pr-checks.yml');

  it('runs only for pull requests into main', () => {
    expect(workflow.on.pull_request_target.branches).toEqual(['main']);
  });

  it('the job that runs author code has no token, no checks, no browser and no result of its own to trust', () => {
    const job = workflow.jobs['build-check'];
    expect(job.permissions).toEqual({});
    expect(runs(job)).toContain('build-pinned.mjs');
    expect(runs(job)).not.toContain('check-built.mjs');
    expect(runs(job)).not.toMatch(/playwright/);
  });

  it('the checks run in another job that never runs author code, on the base commit, with no write permission', () => {
    const job = workflow.jobs['verify-built'];
    expect(runs(job)).toContain('check-built.mjs');
    expect(runs(job)).not.toContain('build-pinned.mjs');
    expect(JSON.stringify(job.permissions)).not.toContain('write');
    const checkout = job.steps.find((step) => String(step.uses).startsWith('actions/checkout@'));
    expect(checkout.with.ref).toBe(['${{', 'github.event.pull_request.base.sha', '}}'].join(' '));
    expect(job.needs).toContain('build-check');
  });

  it('the judge reads only what the verify job uploaded', () => {
    const judge = workflow.jobs['label-judge'];
    expect(judge.needs).toContain('verify-built');
    const downloads = uses(judge).filter((line) => line.includes('download-artifact'));
    expect(downloads.some((line) => line.includes('pr-built'))).toBe(false);
    expect(downloads.some((line) => line.includes('verify-built.outputs.checked-id'))).toBe(true);
  });

  it('no job downloads an artifact by name or pattern: each uses the id a job passed on, and an empty id means no merge', () => {
    for (const [jobId, job] of Object.entries(workflow.jobs))
      for (const step of (job.steps ?? []).filter((item) => String(item.uses).startsWith('actions/download-artifact@'))) {
        expect({ jobId, name: step.with.name, pattern: step.with.pattern }).toEqual({ jobId, name: undefined, pattern: undefined });
        expect(step.with['artifact-ids']).toMatch(/outputs\./);
      }
    expect(workflow.jobs['verify-built'].outputs['checked-id']).toContain('steps.upload.outputs.artifact-id');
    expect(workflow.jobs['build-check'].outputs['built-id']).toContain('steps.upload.outputs.artifact-id');
    expect(workflow.jobs.read.outputs['read-id']).toContain('steps.upload.outputs.artifact-id');
    const merge = workflow.jobs.merge;
    expect(merge.needs).toEqual(expect.arrayContaining(['read', 'verify-built', 'label-judge']));
    const ok = merge.steps.find((step) => step.env?.OK).env.OK;
    expect(ok).toContain("needs.read.outputs.read-id != ''");
    expect(ok).toContain("needs.verify-built.outputs.checked-id != ''");
    expect(ok).toMatch(/\|\| 'false'/);
  });
});

describe('store workflow', () => {
  const workflow = load('store.yml');

  it('publishes only what a verify job checked, and the verify job never runs author code', () => {
    expect(workflow.jobs.publish.needs).toContain('verify-built');
    expect(uses(workflow.jobs.publish).join('\n')).toContain('steps.ids.outputs.ids');
    const verify = workflow.jobs['verify-built'];
    expect(runs(verify)).toContain('check-built.mjs');
    expect(runs(verify)).not.toContain('build-pinned.mjs');
    expect(runs(workflow.jobs.build)).not.toContain('check-built.mjs');
    expect(JSON.stringify(verify.permissions)).not.toContain('write');
  });

  it('every download is by artifact id, never by name or pattern', () => {
    for (const [jobId, job] of Object.entries(workflow.jobs))
      for (const step of (job.steps ?? []).filter((item) => String(item.uses).startsWith('actions/download-artifact@'))) {
        expect({ jobId, name: step.with.name, pattern: step.with.pattern }).toEqual({ jobId, name: undefined, pattern: undefined });
        expect(step.with['artifact-ids']).toBeTruthy();
      }
    expect(Object.keys(workflow.jobs.build.outputs)).toEqual(['artifact-id']);
    expect(Object.keys(workflow.jobs['verify-built'].outputs)).toEqual(['checked-id']);
    expect(workflow.jobs.build.outputs['artifact-id']).toContain('steps.upload.outputs.artifact-id');
    expect(workflow.jobs['verify-built'].outputs['checked-id']).toContain('steps.upload.outputs.artifact-id');
  });

  it('runs one widget per run: no matrix, plain outputs, and runs queue and never cancel each other', () => {
    for (const [jobId, job] of Object.entries(workflow.jobs)) expect({ jobId, strategy: job.strategy }).toEqual({ jobId, strategy: undefined });
    expect(workflow.concurrency['cancel-in-progress']).toBe(false);
    expect(Object.keys(workflow.jobs.plan.outputs).sort()).toEqual(['commit', 'folder', 'id', 'more', 'repo', 'tried']);
    expect(workflow.on.workflow_dispatch.inputs.tried.type).toBe('string');
    expect(workflow.jobs.build.if).toContain("needs.plan.outputs.id != ''");
    expect(workflow.jobs.publish.needs).toEqual(['plan', 'verify-built']);
  });

  it('hands the tried list to the plan through an environment variable, never into the script text', () => {
    const plan = workflow.jobs.plan.steps.find((step) => step.id === 'plan');
    expect(plan.env.TRIED).toContain('inputs.tried');
    expect(plan.run).not.toContain('inputs.');
  });

  it('only the job that starts the next run holds actions: write, it waits for publish and runs only when more widgets wait', () => {
    const writers = Object.entries(workflow.jobs).filter(([, job]) => job.permissions?.actions === 'write');
    expect(writers.map(([jobId]) => jobId)).toEqual(['publish-next']);
    const next = workflow.jobs['publish-next'];
    expect(next.needs).toEqual(['plan', 'publish']);
    expect(next.if).toContain("needs.plan.outputs.more == 'true'");
    expect(next.steps.find((step) => step.env?.TRIED).env.TRIED).toContain('needs.plan.outputs.tried');
    expect(runs(next)).toContain('start-store.mjs');
  });
});

describe('alive workflow', () => {
  const workflow = load('alive.yml');

  it('asks a person for the change: it may write issues only, and never pushes', () => {
    const job = workflow.jobs.withdraw;
    expect(job.permissions).toEqual({ contents: 'read', issues: 'write' });
    const text = runs(job);
    expect(text).not.toMatch(/git (push|commit)/);
    expect(text).toContain('gh issue create');
    expect(text.indexOf('gh issue list')).toBeLessThan(text.indexOf('gh issue create'));
  });
});

describe('every workflow', () => {
  const names = readdirSync(join(import.meta.dirname, '..', '.github', 'workflows')).filter((name) => /\.ya?ml$/.test(name));

  it('has no expression in the name of a job output, because GitHub does not evaluate the keys of outputs', () => {
    expect(names.length).toBeGreaterThan(0);
    for (const name of names)
      for (const [jobId, job] of Object.entries(load(name).jobs ?? {}))
        for (const key of Object.keys(job.outputs ?? {}))
          expect({ name, jobId, key, holdsExpression: key.includes('${{') }).toEqual({ name, jobId, key, holdsExpression: false });
  });

  it('the check sees a planted expression in an output name', () => {
    const planted = parse(`jobs:\n  build:\n    outputs:\n      "built-\${{ matrix.id }}": x\n`);
    expect(Object.keys(planted.jobs.build.outputs).some((key) => key.includes('${{'))).toBe(true);
  });
});
