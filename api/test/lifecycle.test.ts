import { beforeEach, describe, expect, it } from 'vitest';
import { createHarness, mkProject, mkTask, type Agent, type Harness } from './helpers.js';

let h: Harness;
let bob: { agent: Agent; id: string };
let amy: { agent: Agent; id: string };

beforeEach(async () => {
  h = await createHarness();
  await h.addScope('a', 'Alpha');
  bob = await h.addUser('bob', ['a']);
  amy = await h.addUser('amy', ['a']);
});

const patchTask = (p: string, t: string, body: object, agent = bob.agent) =>
  agent.patch(`/api/projects/${p}/tasks/${t}`).send(body);
const comment = (p: string, body: object, agent = bob.agent) => agent.post(`/api/projects/${p}/comments`).send(body);
const comments = async (p: string, q: Record<string, string | number> = {}, agent = bob.agent) =>
  (await agent.get(`/api/projects/${p}/comments`).query({ sort: 'date', dir: 'asc', ...q })).body;
const tasks = async (p: string, archived = true) =>
  (await bob.agent.get(`/api/projects/${p}/tasks`).query({ includeArchived: String(archived) })).body as {
    id: string; title: string; done: boolean; archived: boolean;
  }[];

describe('status changes through comments', () => {
  it('follows the allowed transitions only', async () => {
    const p = await mkProject(bob.agent, 'a', 'P');
    expect((await comment(p.id, { status: 'blocked' })).status).toBe(409); // not started -> blocked
    expect((await comment(p.id, { status: 'completed' })).status).toBe(409); // not started -> completed
    const start = await comment(p.id, { status: 'in_progress' }); // even with no tasks
    expect(start.status).toBe(201);
    expect(start.body.project.status).toBe('in_progress');
    expect(start.body.project.startedAt).not.toBeNull();
    expect((await comment(p.id, { status: 'not_started' })).status).toBe(409);
    expect((await comment(p.id, { status: 'blocked' })).body.project.status).toBe('blocked');
    expect((await comment(p.id, { status: 'in_progress', text: 'unblocked' })).body.project.status).toBe('in_progress');
    expect((await comment(p.id, { status: 'blocked' })).status).toBe(201);
    const done = await comment(p.id, { status: 'completed' }); // blocked -> completed
    expect(done.body.project).toMatchObject({ status: 'completed', progress: 100 });
    expect(done.body.project.completedAt).not.toBeNull();
  });

  it('generates system comments for status changes without text and keeps user text otherwise', async () => {
    const p = await mkProject(bob.agent, 'a', 'P');
    const a = await comment(p.id, { status: 'in_progress' });
    expect(a.body.comment).toMatchObject({ type: 'system', text: 'Status changed to In progress', statusChange: 'in_progress' });
    const b = await comment(p.id, { status: 'blocked', text: '  waiting on vendor  ' });
    expect(b.body.comment).toMatchObject({ type: 'user', text: 'waiting on vendor', statusChange: 'blocked' });
    const c = await comment(p.id, { text: 'just a note' });
    expect(c.body.comment).toMatchObject({ type: 'user', statusChange: null });
    expect(c.body.project.status).toBe('blocked');
  });

  it('rejects empty comments and selecting the current status without text', async () => {
    const p = await mkProject(bob.agent, 'a', 'P');
    expect((await comment(p.id, {})).status).toBe(400);
    expect((await comment(p.id, { text: '   ' })).status).toBe(400);
    expect((await comment(p.id, { status: 'not_started' })).status).toBe(400);
    expect((await comment(p.id, { status: 'not_started', text: 'still waiting' })).status).toBe(201);
    expect((await comment(p.id, { text: 'x'.repeat(2001) })).status).toBe(400);
  });

  it('rejects stale transitions: nothing is saved', async () => {
    const p = await mkProject(bob.agent, 'a', 'P');
    await comment(p.id, { status: 'in_progress' });
    await comment(p.id, { status: 'completed' }, amy.agent);
    // bob still thinks it's in progress and tries In progress -> Blocked
    const before = (await comments(p.id)).total;
    const stale = await comment(p.id, { status: 'blocked', text: 'me too' });
    expect(stale.status).toBe(409);
    expect(stale.body.code).toBe('CONFLICT');
    expect((await comments(p.id)).total).toBe(before);
  });

  it('completing marks all tasks done, including pending ones', async () => {
    const p = await mkProject(bob.agent, 'a', 'P');
    await mkTask(bob.agent, p.id, 't1');
    await mkTask(bob.agent, p.id, 't2');
    await comment(p.id, { status: 'in_progress' });
    const res = await comment(p.id, { status: 'completed' });
    expect(res.body.project).toMatchObject({ doneCount: 2, taskCount: 2, progress: 100 });
    expect((await tasks(p.id)).every((t) => t.done)).toBe(true);
  });

  it('behaves read-only after completion except for plain comments and archived view', async () => {
    const p = await mkProject(bob.agent, 'a', 'P');
    const t = await mkTask(bob.agent, p.id, 't1');
    await comment(p.id, { status: 'in_progress' });
    await comment(p.id, { status: 'completed' });

    expect((await bob.agent.patch(`/api/projects/${p.id}`).send({ title: 'New' })).status).toBe(409);
    expect((await comment(p.id, { status: 'in_progress' })).status).toBe(409);
    expect((await comment(p.id, { status: 'blocked', text: 'x' })).status).toBe(409);
    expect((await comment(p.id, { text: 'post-mortem' })).status).toBe(201);
    expect((await comment(p.id, { status: 'completed', text: 'same status with text' })).status).toBe(201);
    expect((await comment(p.id, { status: 'completed' })).status).toBe(400);
    expect((await mkTaskRaw(p.id)).status).toBe(409);
    expect((await patchTask(p.id, t.id, { title: 'x' })).status).toBe(409);
    expect((await patchTask(p.id, t.id, { done: false })).status).toBe(409);
    expect((await bob.agent.delete(`/api/projects/${p.id}/tasks/${t.id}`)).status).toBe(409);
    expect((await bob.agent.post(`/api/projects/${p.id}/tasks/${t.id}/archive`)).status).toBe(409);
    expect((await bob.agent.post(`/api/projects/${p.id}/tasks/cleanup`)).status).toBe(409);
    expect((await bob.agent.post(`/api/projects/${p.id}/tasks/${t.id}/move`).send({ afterTaskId: null })).status).toBe(409);
    expect((await bob.agent.get(`/api/projects/${p.id}/tasks`).query({ includeArchived: 'true' })).status).toBe(200);
    expect((await bob.agent.post(`/api/projects/${p.id}/clone`).send({ title: 'Clone', scopeId: 'a' })).status).toBe(201);
    expect((await bob.agent.delete(`/api/projects/${p.id}`)).status).toBe(204);
  });

  async function mkTaskRaw(p: string) {
    return bob.agent.post(`/api/projects/${p}/tasks`).send({ title: 'late' });
  }
});

describe('task events and project status', () => {
  it('auto-starts a Not started project when a task is marked done', async () => {
    const p = await mkProject(bob.agent, 'a', 'P');
    const t1 = await mkTask(bob.agent, p.id, 't1');
    await mkTask(bob.agent, p.id, 't2');
    const res = await patchTask(p.id, t1.id, { done: true });
    expect(res.body).toMatchObject({ autoStarted: true, completionPrompt: false });
    expect(res.body.project).toMatchObject({ status: 'in_progress', doneCount: 1, progress: 50 });
    expect(res.body.project.startedAt).not.toBeNull();
    const c = await comments(p.id);
    expect(c.items.map((i: { text: string }) => i.text)).toEqual(['Project started']);
    expect(c.items[0]).toMatchObject({ type: 'system', statusChange: 'in_progress' });
  });

  it('asks for completion when all tasks are done; declining keeps In progress at 100%', async () => {
    const p = await mkProject(bob.agent, 'a', 'P');
    const t1 = await mkTask(bob.agent, p.id, 't1');
    const res = await patchTask(p.id, t1.id, { done: true });
    expect(res.body).toMatchObject({ autoStarted: true, completionPrompt: true });
    expect(res.body.project).toMatchObject({ status: 'in_progress', progress: 100 });
    // declined: nothing else happens
    expect((await bob.agent.get(`/api/projects/${p.id}`)).body.status).toBe('in_progress');
    // accepting
    const done = await bob.agent.post(`/api/projects/${p.id}/complete`);
    expect(done.status).toBe(200);
    expect(done.body.status).toBe('completed');
    const texts = (await comments(p.id)).items.map((i: { text: string }) => i.text);
    expect(texts).toEqual(['Project started', 'Project completed']); // two system comments
  });

  it('rejects a stale completion confirmation', async () => {
    const p = await mkProject(bob.agent, 'a', 'P');
    const t1 = await mkTask(bob.agent, p.id, 't1');
    await patchTask(p.id, t1.id, { done: true });
    await mkTask(amy.agent, p.id, 't2'); // someone adds a task meanwhile
    const res = await bob.agent.post(`/api/projects/${p.id}/complete`);
    expect(res.status).toBe(409);
    expect((await bob.agent.get(`/api/projects/${p.id}`)).body.status).toBe('in_progress');
    expect((await comments(p.id)).total).toBe(1);
  });

  it('does not prompt or change status in Blocked projects', async () => {
    const p = await mkProject(bob.agent, 'a', 'P');
    const t1 = await mkTask(bob.agent, p.id, 't1');
    await comment(p.id, { status: 'in_progress' });
    await comment(p.id, { status: 'blocked' });
    const res = await patchTask(p.id, t1.id, { done: true });
    expect(res.body).toMatchObject({ autoStarted: false, completionPrompt: false });
    expect(res.body.project).toMatchObject({ status: 'blocked', progress: 100 });
    const del = await bob.agent.delete(`/api/projects/${p.id}/tasks/${t1.id}`);
    expect(del.body.completionPrompt).toBe(false);
    expect(del.body.project.status).toBe('blocked');
  });

  it('marking a task not done changes nothing; adding a task may drop progress', async () => {
    const p = await mkProject(bob.agent, 'a', 'P');
    const t1 = await mkTask(bob.agent, p.id, 't1');
    await mkTask(bob.agent, p.id, 't2');
    await patchTask(p.id, t1.id, { done: true });
    const added = await bob.agent.post(`/api/projects/${p.id}/tasks`).send({ title: 't3' });
    expect(added.body.project).toMatchObject({ status: 'in_progress', progress: 33.3 });
    const undone = await patchTask(p.id, t1.id, { done: false });
    expect(undone.body.project).toMatchObject({ status: 'in_progress', progress: 0, doneCount: 0 });
  });

  it('adding a task to a Not started project changes nothing', async () => {
    const p = await mkProject(bob.agent, 'a', 'P');
    const r = await bob.agent.post(`/api/projects/${p.id}/tasks`).send({ title: 't' });
    expect(r.body.project.status).toBe('not_started');
  });

  describe('deleting tasks', () => {
    it('prompts when the remaining tasks are all done (In progress only)', async () => {
      const p = await mkProject(bob.agent, 'a', 'P');
      const t1 = await mkTask(bob.agent, p.id, 't1');
      const t2 = await mkTask(bob.agent, p.id, 't2');
      await patchTask(p.id, t1.id, { done: true });
      const del = await bob.agent.delete(`/api/projects/${p.id}/tasks/${t2.id}`);
      expect(del.body.completionPrompt).toBe(true);
      expect(del.body.snapshot).toMatchObject({ title: 't2', done: false });
    });

    it('stays In progress at 0% when no tasks remain, with no prompt', async () => {
      const p = await mkProject(bob.agent, 'a', 'P');
      const t1 = await mkTask(bob.agent, p.id, 't1');
      const t2 = await mkTask(bob.agent, p.id, 't2');
      await patchTask(p.id, t1.id, { done: true });
      await bob.agent.delete(`/api/projects/${p.id}/tasks/${t1.id}`);
      const del = await bob.agent.delete(`/api/projects/${p.id}/tasks/${t2.id}`);
      expect(del.body.completionPrompt).toBe(false);
      expect(del.body.project).toMatchObject({ status: 'in_progress', progress: 0, taskCount: 0 });
    });

    it('does not prompt or start Not started projects', async () => {
      const p = await mkProject(bob.agent, 'a', 'P');
      const t1 = await mkTask(bob.agent, p.id, 't1');
      const del = await bob.agent.delete(`/api/projects/${p.id}/tasks/${t1.id}`);
      expect(del.body.completionPrompt).toBe(false);
      expect(del.body.project.status).toBe('not_started');
    });

    it('rejects actions on tasks deleted by someone else with a conflict', async () => {
      const p = await mkProject(bob.agent, 'a', 'P');
      const t1 = await mkTask(bob.agent, p.id, 't1');
      await bob.agent.delete(`/api/projects/${p.id}/tasks/${t1.id}`);
      const res = await patchTask(p.id, t1.id, { done: true }, amy.agent);
      expect(res.status).toBe(409);
    });

    it('undo restores the task and recalculates progress without touching status', async () => {
      const p = await mkProject(bob.agent, 'a', 'P');
      const t1 = await mkTask(bob.agent, p.id, 't1', amy.id);
      await mkTask(bob.agent, p.id, 't2');
      await patchTask(p.id, t1.id, { done: true });
      const del = await bob.agent.delete(`/api/projects/${p.id}/tasks/${t1.id}`);
      expect(del.body.project).toMatchObject({ progress: 0, taskCount: 1 });
      const undo = await bob.agent.post(`/api/projects/${p.id}/tasks/restore`).send({ snapshot: del.body.snapshot });
      expect(undo.status).toBe(201);
      expect(undo.body.project).toMatchObject({ status: 'in_progress', progress: 50, taskCount: 2 });
      expect(undo.body.task).toMatchObject({ title: 't1', done: true, assignee: { name: 'Amy' }, createdBy: { name: 'Bob' } });
      expect((await tasks(p.id)).map((t) => t.title)).toEqual(['t2', 't1']); // original position kept
    });

    it('undo works in Blocked projects, restores unassigned if the assignee left, never completes', async () => {
      const p = await mkProject(bob.agent, 'a', 'P');
      const t1 = await mkTask(bob.agent, p.id, 't1', amy.id);
      await comment(p.id, { status: 'in_progress' });
      await comment(p.id, { status: 'blocked' });
      const del = await bob.agent.delete(`/api/projects/${p.id}/tasks/${t1.id}`);
      await h.admin.delete(`/api/admin/users/${amy.id}/scopes/a`);
      const undo = await bob.agent.post(`/api/projects/${p.id}/tasks/restore`).send({ snapshot: del.body.snapshot });
      expect(undo.status).toBe(201);
      expect(undo.body.project.status).toBe('blocked');
      expect(undo.body.task.assignee).toBeNull();
      expect(undo.body.completionPrompt).toBe(false);
    });
  });

  describe('archiving', () => {
    it('archives only done tasks; archived tasks are frozen but deletable and still count', async () => {
      const p = await mkProject(bob.agent, 'a', 'P');
      const t1 = await mkTask(bob.agent, p.id, 't1');
      const t2 = await mkTask(bob.agent, p.id, 't2');
      expect((await bob.agent.post(`/api/projects/${p.id}/tasks/${t1.id}/archive`)).status).toBe(409);
      await patchTask(p.id, t1.id, { done: true });
      const arch = await bob.agent.post(`/api/projects/${p.id}/tasks/${t1.id}/archive`);
      expect(arch.body.task.archived).toBe(true);
      expect(arch.body.project.progress).toBe(50);

      expect((await tasks(p.id, false)).map((t) => t.title)).toEqual(['t2']);
      expect((await tasks(p.id, true)).map((t) => t.title)).toEqual(['t2', 't1']);
      expect((await patchTask(p.id, t1.id, { title: 'x' })).status).toBe(409);
      expect((await patchTask(p.id, t1.id, { done: false })).status).toBe(409);
      expect((await patchTask(p.id, t1.id, { assigneeId: amy.id })).status).toBe(409);
      expect((await bob.agent.post(`/api/projects/${p.id}/tasks/${t1.id}/move`).send({ afterTaskId: t2.id })).status).toBe(409);
      expect((await bob.agent.delete(`/api/projects/${p.id}/tasks/${t1.id}`)).status).toBe(200);
    });

    it('cleanup archives all done tasks; unarchive moves to top; unarchive-all keeps order', async () => {
      const p = await mkProject(bob.agent, 'a', 'P');
      const ids: string[] = [];
      for (const title of ['d', 'c', 'b', 'a']) ids.push((await mkTask(bob.agent, p.id, title)).id);
      // order top->bottom: a, b, c, d
      const byTitle = Object.fromEntries((await tasks(p.id)).map((t) => [t.title, t.id]));
      await patchTask(p.id, byTitle.a!, { done: true });
      await patchTask(p.id, byTitle.c!, { done: true });
      const clean = await bob.agent.post(`/api/projects/${p.id}/tasks/cleanup`);
      expect(clean.body.affected).toBe(2);
      expect((await tasks(p.id, false)).map((t) => t.title)).toEqual(['b', 'd']);
      expect((await bob.agent.post(`/api/projects/${p.id}/tasks/cleanup`)).body.affected).toBe(0);

      const one = await bob.agent.post(`/api/projects/${p.id}/tasks/${byTitle.c!}/unarchive`);
      expect(one.body.task).toMatchObject({ archived: false, done: true });
      expect((await tasks(p.id, true)).map((t) => t.title)).toEqual(['c', 'a', 'b', 'd']);
      const all = await bob.agent.post(`/api/projects/${p.id}/tasks/unarchive-all`);
      expect(all.body.affected).toBe(1);
      expect((await tasks(p.id, false)).map((t) => t.title)).toEqual(['a', 'c', 'b', 'd']);
    });
  });

  describe('ordering', () => {
    it('puts new tasks on top and supports moving tasks', async () => {
      const p = await mkProject(bob.agent, 'a', 'P');
      const ids: Record<string, string> = {};
      for (const title of ['4', '3', '2', '1']) ids[title] = (await mkTask(bob.agent, p.id, title)).id;
      const order = async () => (await tasks(p.id)).map((t) => t.title).join('');
      expect(await order()).toBe('1234');
      await bob.agent.post(`/api/projects/${p.id}/tasks/${ids['1']}/move`).send({ afterTaskId: ids['3'] });
      expect(await order()).toBe('2314');
      await bob.agent.post(`/api/projects/${p.id}/tasks/${ids['4']}/move`).send({ afterTaskId: null });
      expect(await order()).toBe('4231');
      await bob.agent.post(`/api/projects/${p.id}/tasks/${ids['4']}/move`).send({ afterTaskId: ids['1'] });
      expect(await order()).toBe('2314');
      const missing = await bob.agent.post(`/api/projects/${p.id}/tasks/${ids['4']}/move`).send({ afterTaskId: 'nope' });
      expect(missing.status).toBe(409);
    });

    it('survives many repeated moves between the same neighbours (renumbering)', async () => {
      const p = await mkProject(bob.agent, 'a', 'P');
      const a = await mkTask(bob.agent, p.id, 'a');
      const b = await mkTask(bob.agent, p.id, 'b');
      const c = await mkTask(bob.agent, p.id, 'c'); // c, b, a
      // repeatedly squeeze `c` and `a` between b and the other
      for (let i = 0; i < 60; i++) {
        await bob.agent.post(`/api/projects/${p.id}/tasks/${a.id}/move`).send({ afterTaskId: c.id });
        await bob.agent.post(`/api/projects/${p.id}/tasks/${b.id}/move`).send({ afterTaskId: c.id });
      }
      expect((await tasks(p.id)).map((t) => t.title)).toEqual(['c', 'b', 'a']);
    });

    it('keeps done tasks in place', async () => {
      const p = await mkProject(bob.agent, 'a', 'P');
      await mkTask(bob.agent, p.id, 'b');
      const a = await mkTask(bob.agent, p.id, 'a');
      await patchTask(p.id, a.id, { done: true });
      expect((await tasks(p.id)).map((t) => t.title)).toEqual(['a', 'b']);
    });
  });

  it('validates task titles and updates assignees', async () => {
    const p = await mkProject(bob.agent, 'a', 'P');
    expect((await bob.agent.post(`/api/projects/${p.id}/tasks`).send({ title: '  ' })).status).toBe(400);
    expect((await bob.agent.post(`/api/projects/${p.id}/tasks`).send({ title: 'x'.repeat(201) })).status).toBe(400);
    const dup1 = await mkTask(bob.agent, p.id, 'same');
    await mkTask(bob.agent, p.id, 'same'); // duplicates allowed
    const r = await patchTask(p.id, dup1.id, { assigneeId: amy.id });
    expect(r.body.task.assignee).toMatchObject({ id: amy.id, name: 'Amy' });
    const un = await patchTask(p.id, dup1.id, { assigneeId: null });
    expect(un.body.task.assignee).toBeNull();
    expect((await patchTask(p.id, dup1.id, { title: ' renamed ' })).body.task.title).toBe('renamed');
  });
});

describe('comments listing', () => {
  it('sorts, filters and paginates', async () => {
    const p = await mkProject(bob.agent, 'a', 'P');
    await comment(p.id, { text: 'banana' });
    await comment(p.id, { status: 'in_progress', text: 'apple' });
    await comment(p.id, { text: 'cherry' });
    await comment(p.id, { status: 'blocked' });

    const def = await comments(p.id, { sort: 'date', dir: 'desc' });
    expect(def.items.map((i: { text: string }) => i.text)).toEqual(['Status changed to Blocked', 'cherry', 'apple', 'banana']);
    const byText = await comments(p.id, { sort: 'text', dir: 'asc' });
    expect(byText.items.map((i: { text: string }) => i.text)).toEqual(['apple', 'banana', 'cherry', 'Status changed to Blocked']);
    const byStatus = await comments(p.id, { sort: 'status', dir: 'desc' });
    expect(byStatus.items[0].statusChange).toBe('blocked');
    expect((await comments(p.id, { status: 'in_progress' })).items.map((i: { text: string }) => i.text)).toEqual(['apple']);
    expect((await comments(p.id, { q: 'NAN' })).items.map((i: { text: string }) => i.text)).toEqual(['banana']);
    const paged = await comments(p.id, { pageSize: 5, page: 3 });
    expect(paged).toMatchObject({ total: 4, page: 1 });

    const all = (await comments(p.id)).items as { createdAt: string }[];
    const mid = all[1]!.createdAt;
    const ranged = await comments(p.id, { from: mid, to: all[2]!.createdAt });
    expect(ranged.total).toBe(2);
    expect((await bob.agent.get(`/api/projects/${p.id}/comments`).query({ from: 'garbage' })).status).toBe(400);
  });
});
