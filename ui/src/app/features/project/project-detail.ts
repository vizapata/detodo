import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { ApiError, errorMessage } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { DashboardState } from '../../core/dashboard-state.service';
import { elapsedMs, formatElapsed, formatProgress } from '../../core/format';
import { statusBarClass } from '../../core/status';
import { ProjectDetail } from '../../core/models';
import { DialogService } from '../../ui/dialog.service';
import { StatusBadge } from '../../ui/status-badge';
import { ToastService } from '../../ui/toast.service';
import { UserName } from '../../ui/user-name';
import { CommentsPanel } from './comments-panel';
import { TasksPanel } from './tasks-panel';

@Component({
  selector: 'app-project-detail',
  imports: [RouterLink, DatePipe, StatusBadge, UserName, TasksPanel, CommentsPanel],
  templateUrl: './project-detail.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProjectDetailPage {
  /** Bound from the route param via withComponentInputBinding(). */
  readonly id = input.required<string>();

  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly dashboard = inject(DashboardState);
  private readonly dialogs = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly project = signal<ProjectDetail | null>(null);
  protected readonly loadError = signal('');
  protected readonly loading = signal(true);
  /** Bumped to make the child panels reload their data. */
  protected readonly tasksRev = signal(0);
  protected readonly commentsRev = signal(0);
  private readonly now = signal(Date.now());

  protected readonly completed = computed(() => this.project()?.status === 'completed');
  protected readonly elapsed = computed(() => {
    const p = this.project();
    if (!p) return null;
    const ms = elapsedMs(p.startedAt, p.completedAt, this.now());
    return ms === null ? null : formatElapsed(ms);
  });
  protected readonly formatProgress = formatProgress;
  protected readonly statusBar = statusBarClass;

  private seq = 0;

  constructor() {
    const tick = setInterval(() => this.now.set(Date.now()), 30_000);
    this.destroyRef.onDestroy(() => clearInterval(tick));
    effect(() => {
      const id = this.id();
      untracked(() => {
        this.project.set(null);
        void this.load(id);
      });
    });
  }

  private async load(id: string): Promise<boolean> {
    const seq = ++this.seq;
    this.loading.set(true);
    try {
      const project = await this.api.project(id);
      if (seq !== this.seq) return true;
      this.project.set(project);
      this.loadError.set('');
      return true;
    } catch (e) {
      if (seq === this.seq) {
        this.project.set(null);
        this.loadError.set(
          e instanceof ApiError && (e.status === 404 || e.status === 403)
            ? 'This project does not exist or you do not have access to it (it may have been deleted).'
            : errorMessage(e),
        );
      }
      return false;
    } finally {
      if (seq === this.seq) this.loading.set(false);
    }
  }

  /** A child panel changed the project (task event / comment): take the fresh state, refresh comments. */
  protected onProjectChanged(project: ProjectDetail): void {
    this.project.set(project);
    this.commentsRev.update((n) => n + 1);
  }

  protected onCommentAdded(project: ProjectDetail): void {
    this.project.set(project);
    this.tasksRev.update((n) => n + 1); // completing via comment marks every task done
  }

  /** 409 CONFLICT anywhere: refresh everything so no stale UI is left behind. */
  protected async refreshAll(): Promise<void> {
    await this.load(this.id());
    this.tasksRev.update((n) => n + 1);
    this.commentsRev.update((n) => n + 1);
  }

  protected async edit(): Promise<void> {
    const project = this.project();
    if (!project || this.completed()) return;
    const { EditProjectDialog } = await import('./edit-project-dialog');
    const result = await this.dialogs.open<ProjectDetail | 'conflict'>(EditProjectDialog, project);
    if (result === 'conflict') {
      this.toast.error('The project changed in the meantime and can no longer be edited. The view was refreshed.');
      await this.refreshAll();
    } else if (result) {
      this.project.set(result);
      this.toast.success('Project updated.');
    }
  }

  protected async clone(): Promise<void> {
    const project = this.project();
    const me = this.auth.me();
    if (!project || !me) return;
    const { CloneDialog } = await import('./clone-dialog');
    const clone = await this.dialogs.open<ProjectDetail>(CloneDialog, { project, scopes: me.scopes });
    if (!clone) return;
    if (this.dashboard.scopeId() !== clone.scopeId) this.dashboard.setScope(clone.scopeId);
    this.auth.setLastScope(clone.scopeId);
    this.api.setLastScope(clone.scopeId).catch(() => undefined);
    this.toast.success('Project cloned.');
    await this.router.navigate(['/projects', clone.id]);
  }

  protected async remove(): Promise<void> {
    const project = this.project();
    if (!project) return;
    const ok = await this.dialogs.confirm({
      title: 'Delete project',
      message:
        `Delete "${project.title}"?\n\nAll of its tasks and comments will be permanently deleted. This cannot be undone.`,
      confirmLabel: 'Delete project',
      danger: true,
    });
    if (!ok) return;
    try {
      await this.api.deleteProject(project.id);
      this.toast.success('Project deleted.');
      await this.router.navigate(['/dashboard']);
    } catch (e) {
      this.toast.error(errorMessage(e));
      await this.refreshAll();
    }
  }
}
