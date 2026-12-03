import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { PASSWORD, createHarness, mkProject, mkTask, type Harness } from './helpers.js';

let h: Harness;
beforeEach(async () => {
  h = await createHarness();
});

describe('authentication', () => {
  it('requires login for everything except login and health', async () => {
    const anon = request(h.app);
    expect((await anon.get('/api/auth/me')).status).toBe(401);
    expect((await anon.get('/api/scopes/x/projects')).status).toBe(401);
    expect((await anon.get('/api/admin/users')).status).toBe(401);
    expect((await anon.get('/api/health')).body).toEqual({ status: 'ok' });
  });

  it('logs in with username or email, case-insensitively', async () => {
    await h.login('ADMIN');
    const agent = await h.login('Admin@Example.com');
    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body).toMatchObject({ username: 'admin', isAdmin: true, scopes: [] });
  });

  it('rejects bad credentials without revealing which part was wrong', async () => {
    const a = await request(h.app).post('/api/auth/login').send({ login: 'admin', password: 'nope-nope' });
    const b = await request(h.app).post('/api/auth/login').send({ login: 'ghost', password: 'nope-nope' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body.code).toBe('INVALID_CREDENTIALS');
    expect(b.body.message).toBe(a.body.message);
  });

  it('rejects blocked users at login and ends their sessions on the next request', async () => {
    const { agent, id } = await h.addUser('bob');
    expect((await agent.get('/api/auth/me')).status).toBe(200);

    expect((await h.admin.post(`/api/admin/users/${id}/block`)).status).toBe(200);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
    const login = await request(h.app).post('/api/auth/login').send({ login: 'bob', password: PASSWORD });
    expect(login.status).toBe(403);
    expect(login.body.code).toBe('ACCOUNT_BLOCKED');

    await h.admin.post(`/api/admin/users/${id}/unblock`);
    await h.login('bob');
  });

  it('changes password, invalidating other sessions but keeping the current one', async () => {
    const { agent } = await h.addUser('bob');
    const other = await h.login('bob');
    const bad = await agent.post('/api/auth/change-password').send({ currentPassword: 'wrong', newPassword: 'new-password-1' });
    expect(bad.status).toBe(400);
    const short = await agent.post('/api/auth/change-password').send({ currentPassword: PASSWORD, newPassword: 'short' });
    expect(short.status).toBe(400);

    const ok = await agent.post('/api/auth/change-password').send({ currentPassword: PASSWORD, newPassword: 'new-password-1' });
    expect(ok.status).toBe(204);
    expect((await agent.get('/api/auth/me')).status).toBe(200);
    expect((await other.get('/api/auth/me')).status).toBe(401);
    await h.login('bob', 'new-password-1');
  });

  it('logs out', async () => {
    const { agent } = await h.addUser('bob');
    await agent.post('/api/auth/logout').expect(204);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
  });

  it('only returns a valid last scope', async () => {
    await h.addScope('a');
    await h.addScope('b');
    const { agent, id } = await h.addUser('bob', ['a', 'b']);
    expect((await agent.put('/api/me/last-scope').send({ scopeId: 'b' })).status).toBe(204);
    expect((await agent.get('/api/auth/me')).body.lastScopeId).toBe('b');
    expect((await agent.put('/api/me/last-scope').send({ scopeId: 'zzz' })).status).toBe(403);
    await h.admin.delete(`/api/admin/users/${id}/scopes/b`);
    const me = (await agent.get('/api/auth/me')).body;
    expect(me.lastScopeId).toBeNull();
    expect(me.scopes.map((s: { slug: string }) => s.slug)).toEqual(['a']);
  });
});

describe('admin: scopes', () => {
  it('requires the admin role', async () => {
    const { agent } = await h.addUser('bob');
    expect((await agent.get('/api/admin/scopes')).status).toBe(403);
  });

  it('creates, renames (not the slug) and validates slugs', async () => {
    for (const slug of ['Upper', 'has space', 'a_b', '-a', 'a--b', '']) {
      const res = await h.admin.post('/api/admin/scopes').send({ name: 'X', slug });
      expect(res.status, slug).toBe(400);
    }
    await h.addScope('team-1', 'Team One');
    expect((await h.admin.post('/api/admin/scopes').send({ name: 'Dup', slug: 'team-1' })).status).toBe(409);
    const renamed = await h.admin.patch('/api/admin/scopes/team-1').send({ name: 'Renamed', slug: 'other' });
    expect(renamed.body).toMatchObject({ slug: 'team-1', name: 'Renamed' });
  });

  it('deletes a scope only when it has no projects, and drops memberships', async () => {
    await h.addScope('a');
    const { agent, id } = await h.addUser('bob', ['a']);
    const p = await mkProject(agent, 'a', 'Proj');
    const blocked = await h.admin.delete('/api/admin/scopes/a');
    expect(blocked.status).toBe(409);
    expect(blocked.body.code).toBe('SCOPE_NOT_EMPTY');

    await agent.delete(`/api/projects/${p.id}`).expect(204);
    await h.admin.delete('/api/admin/scopes/a').expect(204);
    const users = (await h.admin.get('/api/admin/users')).body as { id: string; scopeIds: string[] }[];
    expect(users.find((u) => u.id === id)!.scopeIds).toEqual([]);
  });
});

describe('admin: users', () => {
  it('creates users with unique username and email (case-insensitive)', async () => {
    await h.addUser('bob');
    const dupName = await h.admin.post('/api/admin/users').send({ username: 'BOB', email: 'x@example.com', displayName: 'X', password: PASSWORD });
    expect(dupName.status).toBe(409);
    const dupMail = await h.admin.post('/api/admin/users').send({ username: 'bob2', email: 'BOB@example.com', displayName: 'X', password: PASSWORD });
    expect(dupMail.status).toBe(409);
    const badName = await h.admin.post('/api/admin/users').send({ username: 'a@b', email: 'y@example.com', displayName: 'X', password: PASSWORD });
    expect(badName.status).toBe(400);
  });

  it('resets passwords', async () => {
    const { agent, id } = await h.addUser('bob');
    await h.admin.post(`/api/admin/users/${id}/password`).send({ password: 'reset-pass-99' }).expect(204);
    expect((await agent.get('/api/auth/me')).status).toBe(401);
    await h.login('bob', 'reset-pass-99');
  });

  it('protects the admin account', async () => {
    expect((await h.admin.delete(`/api/admin/users/${h.adminId}`)).status).toBe(403);
    expect((await h.admin.post(`/api/admin/users/${h.adminId}/block`)).status).toBe(403);
  });

  it('lets the admin work only in scopes they are assigned to', async () => {
    await h.addScope('a');
    expect((await h.admin.get('/api/scopes/a/projects')).status).toBe(403);
    await h.admin.put(`/api/admin/users/${h.adminId}/scopes/a`).expect(200);
    expect((await h.admin.get('/api/scopes/a/projects')).status).toBe(200);
  });

  it('removing a scope membership unassigns tasks in that scope only', async () => {
    await h.addScope('a');
    await h.addScope('b');
    const { agent, id } = await h.addUser('bob', ['a', 'b']);
    const pa = await mkProject(agent, 'a', 'PA');
    const pb = await mkProject(agent, 'b', 'PB');
    await mkTask(agent, pa.id, 'ta', id);
    await mkTask(agent, pb.id, 'tb', id);

    await h.admin.delete(`/api/admin/users/${id}/scopes/a`).expect(200);
    const ta = (await agent.get(`/api/projects/${pa.id}/tasks`)).status; // bob lost access
    expect(ta).toBe(404);
    const viewer = (await h.addUser('amy', ['a'])).agent;
    expect((await viewer.get(`/api/projects/${pa.id}/tasks`)).body[0].assignee).toBeNull();
    expect((await agent.get(`/api/projects/${pb.id}/tasks`)).body[0].assignee.id).toBe(id);
  });

  it('only assigns tasks to scope members', async () => {
    await h.addScope('a');
    const { agent } = await h.addUser('bob', ['a']);
    const outsider = await h.addUser('zed');
    const p = await mkProject(agent, 'a', 'P');
    const res = await agent.post(`/api/projects/${p.id}/tasks`).send({ title: 't', assigneeId: outsider.id });
    expect(res.status).toBe(400);
  });

  it('deleting a user unassigns tasks and shows the creator as removed', async () => {
    await h.addScope('a');
    const bob = await h.addUser('bob', ['a']);
    const amy = await h.addUser('amy', ['a']);
    const p = await mkProject(bob.agent, 'a', 'Bobs project');
    await mkTask(bob.agent, p.id, 'assigned to bob', bob.id);
    await mkTask(amy.agent, p.id, 'assigned to amy', amy.id);
    await bob.agent.post(`/api/projects/${p.id}/comments`).send({ text: 'hello' }).expect(201);

    await h.admin.delete(`/api/admin/users/${bob.id}`).expect(204);
    expect((await bob.agent.get('/api/auth/me')).status).toBe(401);

    const tasks = (await amy.agent.get(`/api/projects/${p.id}/tasks`)).body;
    const forBob = tasks.find((t: { title: string }) => t.title === 'assigned to bob');
    expect(forBob.assignee).toBeNull();
    expect(forBob.createdBy).toMatchObject({ name: 'Bob', removed: true });
    const detail = (await amy.agent.get(`/api/projects/${p.id}`)).body;
    expect(detail.createdBy).toMatchObject({ name: 'Bob', removed: true });
    const comments = (await amy.agent.get(`/api/projects/${p.id}/comments`)).body;
    expect(comments.items[0].createdBy.removed).toBe(true);
    // username is free again
    await h.addUser('bob');
  });

  it('keeps blocked users displayed normally and their tasks assigned', async () => {
    await h.addScope('a');
    const bob = await h.addUser('bob', ['a']);
    const amy = await h.addUser('amy', ['a']);
    const p = await mkProject(bob.agent, 'a', 'P');
    await mkTask(amy.agent, p.id, 't', bob.id);
    await h.admin.post(`/api/admin/users/${bob.id}/block`);
    const t = (await amy.agent.get(`/api/projects/${p.id}/tasks`)).body[0];
    expect(t.assignee).toMatchObject({ id: bob.id, name: 'Bob', removed: false, blocked: true });
  });
});
