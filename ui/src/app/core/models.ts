/** Models mirroring docs/api.md exactly. */

export type Status = 'not_started' | 'in_progress' | 'blocked' | 'completed';

export interface UserRef {
  id: string | null;
  name: string;
  removed: boolean;
  blocked: boolean;
}

export interface ScopeRef {
  slug: string;
  name: string;
}

export interface Me {
  id: string;
  username: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  lastScopeId: string | null;
  scopes: ScopeRef[];
}

export interface ProjectSummary {
  id: string;
  scopeId: string;
  title: string;
  status: Status;
  progress: number;
  taskCount: number;
  doneCount: number;
  createdBy: UserRef;
  createdAt: string;
}

export interface ProjectDetail extends ProjectSummary {
  description: string;
  scope: ScopeRef;
  startedAt: string | null;
  completedAt: string | null;
}

export interface Task {
  id: string;
  projectId: string;
  title: string;
  done: boolean;
  archived: boolean;
  assignee: UserRef | null;
  position: number;
  createdBy: UserRef;
  createdAt: string;
}

export interface TaskSnapshot {
  title: string;
  assigneeId: string | null;
  done: boolean;
  archived: boolean;
  position: number;
  createdBy: { id: string; name: string };
  createdAt: string;
}

export type CommentType = 'user' | 'system';

export interface ProjectComment {
  id: string;
  projectId: string;
  type: CommentType;
  text: string;
  statusChange: Status | null;
  createdBy: UserRef;
  createdAt: string;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface TaskResult {
  task: Task | null;
  project: ProjectDetail;
  autoStarted: boolean;
  completionPrompt: boolean;
  snapshot?: TaskSnapshot;
  affected?: number;
}

export interface ScopeMember {
  id: string;
  username: string;
  displayName: string;
  blocked: boolean;
}

export interface AdminScope {
  slug: string;
  name: string;
  createdAt: string;
}

export interface AdminUser {
  id: string;
  username: string;
  email: string;
  displayName: string;
  isAdmin: boolean;
  blocked: boolean;
  scopeIds: string[];
  createdAt: string;
}

// ---- Query / request types ------------------------------------------------

export type DashboardTab = 'pending' | 'done';
export type ProjectSortKey = 'status' | 'progress' | 'title' | 'created';
export type SortDir = 'asc' | 'desc';

export interface ProjectListQuery {
  tab: DashboardTab;
  q: string;
  status: Status | '';
  assignedToMe: boolean;
  sort: ProjectSortKey;
  dir: SortDir;
  page: number;
  pageSize: number;
}

export type CommentSortKey = 'date' | 'status' | 'text';

export interface CommentListQuery {
  q: string;
  status: Status | '';
  from: string;
  to: string;
  sort: CommentSortKey;
  dir: SortDir;
  page: number;
  pageSize: number;
}

export interface TaskPatch {
  title?: string;
  assigneeId?: string | null;
  done?: boolean;
}

export const PAGE_SIZES = [5, 10, 20, 50, 100] as const;
