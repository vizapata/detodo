import { beforeEach, describe, expect, it } from 'vitest';
import { createHarness, mkProject, mkTask, type Agent, type Harness } from './helpers.js';

let h: Harness;
let bob: { agent: Agent; id: string };
let amy: { agent: Agent; id: string };

beforeEach(async () => {
  h = await createHarness();
  await h.addScope('a', 'Alpha');
  await h.addScope('b', 'Beta');
  bob = await h.addUser('bob', ['a', 'b']);
  amy = await h.addUser('amy', ['a']);
});

describe('projects: validation and uniqueness', () => {
  it('validates title and description', async () => {
    const post = (body: object) => bob.agent.post('/api/scopes/a/projects').send(body);
    expect((await post({ title: '   ' })).status).toBe(400);
    expect((await post({ title: 'x'.repeat(121) })).status).toBe(400);
    expect((await post({ title: 'ok', description: 'd'.repeat(2001) })).status).toBe(400);
    const ok = await post({ title: '  Padded  ', description: '  ' });
    expect(ok.status).toBe(201);
    expect(ok.body).toMatchObject({ title: 'Padded', description: '', status: 'not_started', progress: 0 });
    expect(ok.body.startedAt).toBeNull();
  });

  it('enforces unique titles per scope, case-insensitively, on create / rename / clone', async () => {
    const p1 = await mkProject(bob.agent, 'a', 'Website');
    const dup = await bob.agent.post('/api/scopes/a/projects').send({ title: '  wEbSiTe ' });
    expect(dup.status).toBe(409);
    expect(dup.body.code).toBe('DUPLICATE_TITLE');
    await mkProject(bob.agent, 'b', 'Website'); // other scope is fine

    const p2 = await mkProject(bob.agent, 'a', 'Other');
    expect((await bob.agent.patch(`/api/projects/${p2.id}`).send({ title: 'WEBSITE' })).status).toBe(409);
    // renaming to a different case of its own title is fine
    expect((await bob.agent.patch(`/api/projects/${p1.id}`).send({ title: 'WEBSITE' })).status).toBe(200);
    // old title is free after rename
    expect((await bob.agent.patch(`/api/projects/${p2.id}`).send({ title: 'Other 2' })).status).toBe(200);
    await mkProject(bob.agent, 'a', 'Other');

    const clone = await bob.agent.post(`/api/projects/${p1.id}/clone`).send({ title: 'website', scopeId: 'a' });
    expect(clone.status).toBe(409);

    const avail = (title: string, exclude?: string) =>
      bob.agent.get('/api/scopes/a/title-available').query({ title, excludeProjectId: exclude }).then((r) => r.body.available);
    expect(await avail('website')).toBe(false);
    expect(await avail('website', p1.id)).toBe(true);
    expect(await avail('fresh')).toBe(true);
  });

  it('keeps unique titles after deleting a project', async () => {
    const p = await mkProject(bob.agent, 'a', 'Gone');
    await bob.agent.delete(`/api/projects/${p.id}`).expect(204);
    await mkProject(bob.agent, 'a', 'Gone');
  });

  it('hides projects from users outside the scope', async () => {
    const p = await mkProject(bob.agent, 'b', 'Secret');
    expect((await amy.agent.get(`/api/projects/${p.id}`)).status).toBe(404);
    expect((await amy.agent.get('/api/scopes/b/projects')).status).toBe(403);
    expect((await amy.agent.post('/api/scopes/b/projects').send({ title: 'x' })).status).toBe(403);
  });

  it('lets any scope member edit and delete', async () => {
    const p = await mkProject(bob.agent, 'a', 'Shared');
    expect((await amy.agent.patch(`/api/projects/${p.id}`).send({ description: 'by amy' })).body.description).toBe('by amy');
    await amy.agent.delete(`/api/projects/${p.id}`).expect(204);
    expect((await bob.agent.get(`/api/projects/${p.id}`)).status).toBe(404);
  });

  it('hard-deletes tasks and comments with the project', async () => {
    const p = await mkProject(bob.agent, 'a', 'P');
    await mkTask(bob.agent, p.id, 't1');
    await bob.agent.post(`/api/projects/${p.id}/comments`).send({ text: 'c' });
    await bob.agent.delete(`/api/projects/${p.id}`).expect(204);
    expect(h.fake.count('tasks')).toBe(0);
    expect(h.fake.count('comments')).toBe(0);
    expect(h.fake.count('projects')).toBe(0);
  });
});

describe('projects: dashboard listing', () => {
  async function seed() {
    const mk = async (title: string, description = '') => (await mkProject(bob.agent, 'a', title, description)).id;
    const alpha = await mk('Alpha', 'first thing');
    const bravo = await mk('bravo');
    const charlie = await mk('Charlie', 'mentions ALPHA text');
    const delta = await mk('Delta');
    // Alpha: in progress 1/2, Bravo: in progress 0/0 -> blocked, Charlie: not started, Delta: completed
    const t1 = await mkTask(bob.agent, alpha, 't1', amy.id);
    await mkTask(bob.agent, alpha, 't2', amy.id);
    await bob.agent.patch(`/api/projects/${alpha}/tasks/${t1.id}`).send({ done: true });
    await bob.agent.post(`/api/projects/${bravo}/comments`).send({ status: 'in_progress' });
    await bob.agent.post(`/api/projects/${bravo}/comments`).send({ status: 'blocked' });
    await bob.agent.post(`/api/projects/${delta}/comments`).send({ status: 'in_progress' });
    await bob.agent.post(`/api/projects/${delta}/comments`).send({ status: 'completed' });
    return { alpha, bravo, charlie, delta };
  }
  const list = (agent: Agent, q: Record<string, string | number> = {}) =>
    agent.get('/api/scopes/a/projects').query(q).then((r) => r.body);

  it('splits Pending and Done tabs and defaults to newest first', async () => {
    await seed();
    const pending = await list(bob.agent);
    expect(pending.items.map((i: { title: string }) => i.title)).toEqual(['Charlie', 'bravo', 'Alpha']);
    const done = await list(bob.agent, { tab: 'done' });
    expect(done.items.map((i: { title: string }) => i.title)).toEqual(['Delta']);
    expect(done.items[0]).toMatchObject({ progress: 100, status: 'completed' });
  });

  it('filters by text (title or description, case-insensitive), status and assigned-to-me', async () => {
    const { alpha } = await seed();
    const byText = await list(bob.agent, { q: 'alpha' });
    expect(byText.items.map((i: { title: string }) => i.title).sort()).toEqual(['Alpha', 'Charlie']);
    const blocked = await list(bob.agent, { status: 'blocked' });
    expect(blocked.items.map((i: { title: string }) => i.title)).toEqual(['bravo']);
    const mine = await list(amy.agent, { assignedToMe: 'true' });
    expect(mine.items.map((i: { id: string }) => i.id)).toEqual([alpha]);
    expect((await list(bob.agent, { assignedToMe: 'true' })).total).toBe(0);
  });

  it('assigned-to-me ignores projects whose assigned tasks are all done', async () => {
    const { alpha } = await seed();
    const tasks = (await amy.agent.get(`/api/projects/${alpha}/tasks`)).body as { id: string; done: boolean }[];
    const open = tasks.find((t) => !t.done)!;
    await amy.agent.patch(`/api/projects/${alpha}/tasks/${open.id}`).send({ done: true });
    expect((await list(amy.agent, { assignedToMe: 'true' })).total).toBe(0);
  });

  it('sorts by status, progress, title and created', async () => {
    await seed();
    const titles = async (q: Record<string, string>) => (await list(bob.agent, q)).items.map((i: { title: string }) => i.title);
    expect(await titles({ sort: 'status', dir: 'asc' })).toEqual(['Charlie', 'Alpha', 'bravo']);
    expect(await titles({ sort: 'status', dir: 'desc' })).toEqual(['bravo', 'Alpha', 'Charlie']);
    expect(await titles({ sort: 'progress', dir: 'desc' })).toEqual(['Alpha', 'Charlie', 'bravo']);
    expect(await titles({ sort: 'title', dir: 'asc' })).toEqual(['Alpha', 'bravo', 'Charlie']);
    expect(await titles({ sort: 'created', dir: 'asc' })).toEqual(['Alpha', 'bravo', 'Charlie']);
  });

  it('paginates, validates page sizes and clamps the page', async () => {
    for (let i = 1; i <= 12; i++) await mkProject(bob.agent, 'a', `P${String(i).padStart(2, '0')}`);
    const page2 = await list(bob.agent, { pageSize: 5, page: 2, sort: 'title', dir: 'asc' });
    expect(page2.items.map((i: { title: string }) => i.title)).toEqual(['P06', 'P07', 'P08', 'P09', 'P10']);
    expect(page2).toMatchObject({ total: 12, page: 2, pageSize: 5 });
    const clamped = await list(bob.agent, { pageSize: 5, page: 99 });
    expect(clamped.page).toBe(3);
    expect(clamped.items).toHaveLength(2);
    expect((await h.admin.get('/api/scopes/a/projects')).status).toBe(403);
    expect((await bob.agent.get('/api/scopes/a/projects').query({ pageSize: 7 })).status).toBe(400);
  });

  it('formats progress to one decimal digit', async () => {
    const p = await mkProject(bob.agent, 'a', 'Prog');
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push((await mkTask(bob.agent, p.id, `t${i}`)).id);
    const r = await bob.agent.patch(`/api/projects/${p.id}/tasks/${ids[0]}`).send({ done: true });
    expect(r.body.project.progress).toBe(33.3);
    const r2 = await bob.agent.patch(`/api/projects/${p.id}/tasks/${ids[1]}`).send({ done: true });
    expect(r2.body.project.progress).toBe(66.7);
  });
});

describe('projects: cloning', () => {
  it('copies description and all tasks (unassigned, not done, unarchived, in order) but not comments', async () => {
    const src = await mkProject(bob.agent, 'a', 'Source', 'desc');
    const t1 = await mkTask(bob.agent, src.id, 'first', amy.id);
    await mkTask(bob.agent, src.id, 'second');
    const t3 = await mkTask(bob.agent, src.id, 'third'); // order top->bottom: third, second, first
    await bob.agent.patch(`/api/projects/${src.id}/tasks/${t1.id}`).send({ done: true });
    await bob.agent.post(`/api/projects/${src.id}/tasks/${t1.id}/archive`);
    await bob.agent.post(`/api/projects/${src.id}/comments`).send({ text: 'note' });
    await bob.agent.post(`/api/projects/${src.id}/tasks/${t3.id}/move`).send({ afterTaskId: null });

    const res = await amy.agent.post(`/api/projects/${src.id}/clone`).send({ title: 'Source (copy)', scopeId: 'a' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      title: 'Source (copy)',
      description: 'desc',
      status: 'not_started',
      taskCount: 3,
      doneCount: 0,
      progress: 0,
      createdBy: { name: 'Amy' },
    });
    const tasks = (await amy.agent.get(`/api/projects/${res.body.id}/tasks`).query({ includeArchived: 'true' })).body;
    expect(tasks.map((t: { title: string }) => t.title)).toEqual(['third', 'second', 'first']);
    expect(tasks.every((t: { done: boolean; archived: boolean; assignee: unknown }) => !t.done && !t.archived && t.assignee === null)).toBe(true);
    expect(tasks.every((t: { createdBy: { name: string } }) => t.createdBy.name === 'Amy')).toBe(true);
    const comments = (await amy.agent.get(`/api/projects/${res.body.id}/comments`)).body;
    expect(comments.total).toBe(0);
  });

  it('clones completed projects and across scopes, only into assigned scopes', async () => {
    const src = await mkProject(bob.agent, 'a', 'Done one');
    await bob.agent.post(`/api/projects/${src.id}/comments`).send({ status: 'in_progress' });
    await bob.agent.post(`/api/projects/${src.id}/comments`).send({ status: 'completed' });
    const ok = await bob.agent.post(`/api/projects/${src.id}/clone`).send({ title: 'Done one', scopeId: 'b' });
    expect(ok.status).toBe(201);
    expect(ok.body.scopeId).toBe('b');
    const noAccess = await amy.agent.post(`/api/projects/${src.id}/clone`).send({ title: 'x', scopeId: 'b' });
    expect(noAccess.status).toBe(403);
  });
});
