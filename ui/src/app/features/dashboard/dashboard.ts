import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { errorMessage } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { DashboardState } from '../../core/dashboard-state.service';
import { formatProgress } from '../../core/format';
import { ProjectDetail, ProjectListQuery, ProjectSortKey, ProjectSummary } from '../../core/models';
import { PENDING_STATUSES, statusBarClass, statusLabel } from '../../core/status';
import { DialogService } from '../../ui/dialog.service';
import { Pager } from '../../ui/pager';
import { StatusBadge } from '../../ui/status-badge';
import { UserName } from '../../ui/user-name';

interface Column {
  key: ProjectSortKey;
  label: string;
}

@Component({
  selector: 'app-dashboard',
  imports: [FormsModule, RouterLink, DatePipe, Pager, StatusBadge, UserName],
  templateUrl: './dashboard.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DashboardPage {
  protected readonly auth = inject(AuthService);
  protected readonly state = inject(DashboardState);
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);
  private readonly dialogs = inject(DialogService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly items = signal<ProjectSummary[]>([]);
  protected readonly total = signal(0);
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly loaded = signal(false);

  protected readonly pendingStatuses = PENDING_STATUSES;
  protected readonly statusLabel = statusLabel;
  protected readonly formatProgress = formatProgress;
  protected readonly statusBar = statusBarClass;
  protected readonly columns: Column[] = [
    { key: 'title', label: 'Title' },
    { key: 'status', label: 'Status' },
    { key: 'progress', label: 'Progress' },
    { key: 'created', label: 'Created' },
  ];

  private seq = 0;
  private debounce: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.state.ensureScope();
    this.destroyRef.onDestroy(() => clearTimeout(this.debounce));

    effect(() => {
      const scope = this.state.scopeId();
      const query: ProjectListQuery = {
        tab: this.state.tab(),
        q: this.state.q(),
        status: this.state.status(),
        assignedToMe: this.state.assignedToMe(),
        sort: this.state.sort(),
        dir: this.state.dir(),
        page: this.state.page(),
        pageSize: this.state.pageSize(),
      };
      if (scope) untracked(() => void this.load(scope, query));
    });
  }

  protected async load(scope: string, query: ProjectListQuery): Promise<void> {
    const seq = ++this.seq;
    this.loading.set(true);
    this.error.set('');
    try {
      const page = await this.api.listProjects(scope, query);
      if (seq !== this.seq) return;
      this.items.set(page.items);
      this.total.set(page.total);
      this.loaded.set(true);
      if (page.page !== query.page) this.state.page.set(page.page); // server clamped an out-of-range page
    } catch (e) {
      if (seq !== this.seq) return;
      this.error.set(errorMessage(e));
    } finally {
      if (seq === this.seq) this.loading.set(false);
    }
  }

  protected refresh(): void {
    const scope = this.state.scopeId();
    if (!scope) return;
    void this.load(scope, {
      tab: this.state.tab(),
      q: this.state.q(),
      status: this.state.status(),
      assignedToMe: this.state.assignedToMe(),
      sort: this.state.sort(),
      dir: this.state.dir(),
      page: this.state.page(),
      pageSize: this.state.pageSize(),
    });
  }

  // ---- interactions -----------------------------------------------------------------------

  protected scopeName(): string {
    const slug = this.state.scopeId();
    return this.auth.me()?.scopes.find((s) => s.slug === slug)?.name ?? slug ?? '';
  }

  protected switchScope(event: Event): void {
    const slug = (event.target as HTMLSelectElement).value;
    clearTimeout(this.debounce);
    this.state.setScope(slug);
    this.auth.setLastScope(slug);
    this.api.setLastScope(slug).catch(() => undefined);
  }

  protected onQuery(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => this.state.setQuery(value), 300);
  }

  protected onStatus(event: Event): void {
    this.state.setStatus((event.target as HTMLSelectElement).value as ProjectListQuery['status']);
  }

  protected onAssigned(event: Event): void {
    this.state.setAssignedToMe((event.target as HTMLInputElement).checked);
  }

  protected clearFilters(): void {
    clearTimeout(this.debounce);
    this.state.clearFilters();
  }

  protected sortBy(key: ProjectSortKey): void {
    if (this.state.sort() === key) {
      this.state.setSort(key, this.state.dir() === 'asc' ? 'desc' : 'asc');
    } else {
      this.state.setSort(key, key === 'created' || key === 'progress' ? 'desc' : 'asc');
    }
  }

  protected ariaSort(key: ProjectSortKey): 'ascending' | 'descending' | 'none' {
    if (this.state.sort() !== key) return 'none';
    return this.state.dir() === 'asc' ? 'ascending' : 'descending';
  }

  protected open(project: ProjectSummary): void {
    void this.router.navigate(['/projects', project.id]);
  }

  protected async newProject(): Promise<void> {
    const scopeId = this.state.scopeId();
    if (!scopeId) return;
    const { NewProjectDialog } = await import('./new-project-dialog');
    const project = await this.dialogs.open<ProjectDetail>(NewProjectDialog, { scopeId, scopeName: this.scopeName() });
    if (project) await this.router.navigate(['/projects', project.id]);
  }
}
