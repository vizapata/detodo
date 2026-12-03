import { pino } from 'pino';
import request from 'supertest';
import type { Express } from 'express';
import { createApp } from '../src/app.js';
import type { Config } from '../src/config.js';
import type { AppContext } from '../src/db.js';
import { createUser } from '../src/services/admin.js';
import { createFakeDb, type FakeFirestore } from './fakeFirestore.js';

export type Agent = ReturnType<typeof request.agent>;

export interface Harness {
  ctx: AppContext;
  fake: FakeFirestore;
  app: Express;
  /** Logged-in admin agent. */
  admin: Agent;
  adminId: string;
  /** Creates a user (through the admin API) and returns a logged-in agent. */
  addUser(username: string, scopes?: string[]): Promise<{ agent: Agent; id: string }>;
  addScope(slug: string, name?: string): Promise<void>;
  login(login: string, password?: string): Promise<Agent>;
}

export const PASSWORD = 'correct-horse-1';

export async function createHarness(): Promise<Harness> {
  const { fake, db } = createFakeDb();
  let clock = Date.UTC(2026, 0, 1);
  const config: Config = {
    port: 0,
    nodeEnv: 'test',
    jwtSecret: 'test-secret-test-secret-test-secret-123',
    sessionHours: 1,
    cookieSecure: false,
    trustProxy: 0,
  };
  const ctx: AppContext = { db, config, now: () => (clock += 1000) };
  const app = createApp(ctx, pino({ level: 'silent' }));

  const adminUser = await createUser(ctx, {
    username: 'admin',
    email: 'admin@example.com',
    displayName: 'Admin',
    password: PASSWORD,
    isAdmin: true,
  });

  const login = async (l: string, password = PASSWORD) => {
    const agent = request.agent(app);
    const res = await agent.post('/api/auth/login').send({ login: l, password });
    if (res.status !== 200) throw new Error(`login failed for ${l}: ${res.status} ${JSON.stringify(res.body)}`);
    return agent;
  };

  const admin = await login('admin');
  const h: Harness = {
    ctx,
    fake,
    app,
    admin,
    adminId: adminUser.id,
    async addScope(slug, name = slug.toUpperCase()) {
      const res = await admin.post('/api/admin/scopes').send({ slug, name });
      if (res.status !== 201) throw new Error(`addScope failed: ${JSON.stringify(res.body)}`);
    },
    async addUser(username, scopes = []) {
      const res = await admin.post('/api/admin/users').send({
        username,
        email: `${username}@example.com`,
        displayName: username[0]!.toUpperCase() + username.slice(1),
        password: PASSWORD,
        scopeIds: scopes,
      });
      if (res.status !== 201) throw new Error(`addUser failed: ${JSON.stringify(res.body)}`);
      return { agent: await login(username), id: res.body.id as string };
    },
    login,
  };
  return h;
}

export async function mkProject(agent: Agent, scope: string, title: string, description = '') {
  const res = await agent.post(`/api/scopes/${scope}/projects`).send({ title, description });
  if (res.status !== 201) throw new Error(`mkProject failed: ${JSON.stringify(res.body)}`);
  return res.body as { id: string; status: string; title: string };
}

export async function mkTask(agent: Agent, projectId: string, title: string, assigneeId?: string) {
  const res = await agent.post(`/api/projects/${projectId}/tasks`).send({ title, assigneeId });
  if (res.status !== 201) throw new Error(`mkTask failed: ${JSON.stringify(res.body)}`);
  return res.body.task as { id: string };
}
