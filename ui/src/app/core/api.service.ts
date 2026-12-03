import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  AdminScope,
  AdminUser,
  CommentListQuery,
  Me,
  Page,
  ProjectComment,
  ProjectDetail,
  ProjectListQuery,
  ProjectSummary,
  ScopeMember,
  Task,
  TaskPatch,
  TaskResult,
  TaskSnapshot,
} from './models';

type Params = Record<string, string | number | boolean | null | undefined>;

function toParams(params: Params): HttpParams {
  let result = new HttpParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '' || value === false) continue;
    result = result.set(key, String(value));
  }
  return result;
}

/** Thin promise-based wrapper over the REST API (docs/api.md). Errors surface as ApiError. */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  private get<T>(url: string, params: Params = {}): Promise<T> {
    return firstValueFrom(this.http.get<T>(url, { params: toParams(params) }));
  }
  private post<T>(url: string, body: unknown = {}): Promise<T> {
    return firstValueFrom(this.http.post<T>(url, body));
  }
  private put<T>(url: string, body: unknown = {}): Promise<T> {
    return firstValueFrom(this.http.put<T>(url, body));
  }
  private patch<T>(url: string, body: unknown): Promise<T> {
    return firstValueFrom(this.http.patch<T>(url, body));
  }
  private del<T>(url: string): Promise<T> {
    return firstValueFrom(this.http.delete<T>(url));
  }

  // ---- auth ---------------------------------------------------------------
  login(login: string, password: string): Promise<Me> {
    return this.post('/api/auth/login', { login, password });
  }
  logout(): Promise<void> {
    return this.post('/api/auth/logout');
  }
  me(): Promise<Me> {
    return this.get('/api/auth/me');
  }
  changePassword(currentPassword: string, newPassword: string): Promise<void> {
    return this.post('/api/auth/change-password', { currentPassword, newPassword });
  }
  setLastScope(scopeId: string): Promise<void> {
    return this.put('/api/me/last-scope', { scopeId });
  }

  // ---- scopes -------------------------------------------------------------
  members(slug: string): Promise<ScopeMember[]> {
    return this.get(`/api/scopes/${enc(slug)}/members`);
  }
  async titleAvailable(slug: string, title: string, excludeProjectId?: string): Promise<boolean> {
    const res = await this.get<{ available: boolean }>(`/api/scopes/${enc(slug)}/title-available`, {
      title,
      excludeProjectId,
    });
    return res.available;
  }

  // ---- projects -----------------------------------------------------------
  listProjects(slug: string, q: ProjectListQuery): Promise<Page<ProjectSummary>> {
    return this.get(`/api/scopes/${enc(slug)}/projects`, {
      tab: q.tab,
      q: q.q.trim(),
      status: q.tab === 'pending' ? q.status : '',
      assignedToMe: q.assignedToMe,
      sort: q.sort,
      dir: q.dir,
      page: q.page,
      pageSize: q.pageSize,
    });
  }
  createProject(slug: string, title: string, description: string): Promise<ProjectDetail> {
    return this.post(`/api/scopes/${enc(slug)}/projects`, { title, description });
  }
  project(id: string): Promise<ProjectDetail> {
    return this.get(`/api/projects/${enc(id)}`);
  }
  updateProject(id: string, patch: { title?: string; description?: string }): Promise<ProjectDetail> {
    return this.patch(`/api/projects/${enc(id)}`, patch);
  }
  deleteProject(id: string): Promise<void> {
    return this.del(`/api/projects/${enc(id)}`);
  }
  cloneProject(id: string, title: string, scopeId: string): Promise<ProjectDetail> {
    return this.post(`/api/projects/${enc(id)}/clone`, { title, scopeId });
  }
  completeProject(id: string): Promise<ProjectDetail> {
    return this.post(`/api/projects/${enc(id)}/complete`);
  }

  // ---- tasks --------------------------------------------------------------
  tasks(projectId: string, includeArchived: boolean): Promise<Task[]> {
    return this.get(`/api/projects/${enc(projectId)}/tasks`, { includeArchived });
  }
  addTask(projectId: string, title: string, assigneeId?: string | null): Promise<TaskResult> {
    return this.post(`/api/projects/${enc(projectId)}/tasks`, { title, assigneeId: assigneeId ?? undefined });
  }
  patchTask(projectId: string, taskId: string, patch: TaskPatch): Promise<TaskResult> {
    return this.patch(`/api/projects/${enc(projectId)}/tasks/${enc(taskId)}`, patch);
  }
  deleteTask(projectId: string, taskId: string): Promise<TaskResult> {
    return this.del(`/api/projects/${enc(projectId)}/tasks/${enc(taskId)}`);
  }
  restoreTask(projectId: string, snapshot: TaskSnapshot): Promise<TaskResult> {
    return this.post(`/api/projects/${enc(projectId)}/tasks/restore`, { snapshot });
  }
  moveTask(projectId: string, taskId: string, afterTaskId: string | null): Promise<TaskResult> {
    return this.post(`/api/projects/${enc(projectId)}/tasks/${enc(taskId)}/move`, { afterTaskId });
  }
  archiveTask(projectId: string, taskId: string): Promise<TaskResult> {
    return this.post(`/api/projects/${enc(projectId)}/tasks/${enc(taskId)}/archive`);
  }
  unarchiveTask(projectId: string, taskId: string): Promise<TaskResult> {
    return this.post(`/api/projects/${enc(projectId)}/tasks/${enc(taskId)}/unarchive`);
  }
  cleanupTasks(projectId: string): Promise<TaskResult> {
    return this.post(`/api/projects/${enc(projectId)}/tasks/cleanup`);
  }
  unarchiveAllTasks(projectId: string): Promise<TaskResult> {
    return this.post(`/api/projects/${enc(projectId)}/tasks/unarchive-all`);
  }

  // ---- comments -----------------------------------------------------------
  comments(projectId: string, q: CommentListQuery): Promise<Page<ProjectComment>> {
    return this.get(`/api/projects/${enc(projectId)}/comments`, {
      q: q.q.trim(),
      status: q.status,
      from: q.from,
      to: q.to,
      sort: q.sort,
      dir: q.dir,
      page: q.page,
      pageSize: q.pageSize,
    });
  }
  addComment(
    projectId: string,
    body: { text?: string; status?: string },
  ): Promise<{ comment: ProjectComment; project: ProjectDetail }> {
    return this.post(`/api/projects/${enc(projectId)}/comments`, body);
  }

  // ---- admin --------------------------------------------------------------
  adminScopes(): Promise<AdminScope[]> {
    return this.get('/api/admin/scopes');
  }
  adminCreateScope(name: string, slug: string): Promise<AdminScope> {
    return this.post('/api/admin/scopes', { name, slug });
  }
  adminRenameScope(slug: string, name: string): Promise<AdminScope> {
    return this.patch(`/api/admin/scopes/${enc(slug)}`, { name });
  }
  adminDeleteScope(slug: string): Promise<void> {
    return this.del(`/api/admin/scopes/${enc(slug)}`);
  }
  adminUsers(): Promise<AdminUser[]> {
    return this.get('/api/admin/users');
  }
  adminCreateUser(body: {
    username: string;
    email: string;
    displayName: string;
    password: string;
    scopeIds: string[];
  }): Promise<AdminUser> {
    return this.post('/api/admin/users', body);
  }
  adminSetPassword(id: string, password: string): Promise<void> {
    return this.post(`/api/admin/users/${enc(id)}/password`, { password });
  }
  adminAssignScope(id: string, slug: string): Promise<void> {
    return this.put(`/api/admin/users/${enc(id)}/scopes/${enc(slug)}`);
  }
  adminUnassignScope(id: string, slug: string): Promise<void> {
    return this.del(`/api/admin/users/${enc(id)}/scopes/${enc(slug)}`);
  }
  adminBlock(id: string): Promise<void> {
    return this.post(`/api/admin/users/${enc(id)}/block`);
  }
  adminUnblock(id: string): Promise<void> {
    return this.post(`/api/admin/users/${enc(id)}/unblock`);
  }
  adminDeleteUser(id: string): Promise<void> {
    return this.del(`/api/admin/users/${enc(id)}`);
  }
}

function enc(value: string): string {
  return encodeURIComponent(value);
}
