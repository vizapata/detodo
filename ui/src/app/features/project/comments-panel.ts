import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiError, errorMessage } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import { CommentListQuery, CommentSortKey, ProjectComment, ProjectDetail, SortDir, Status } from '../../core/models';
import { STATUS_ORDER, commentStatusOptions, statusLabel } from '../../core/status';
import { DialogService } from '../../ui/dialog.service';
import { Pager } from '../../ui/pager';
import { StatusBadge } from '../../ui/status-badge';
import { ToastService } from '../../ui/toast.service';
import { UserName } from '../../ui/user-name';

const MAX_TEXT = 2000;

@Component({
  selector: 'app-comments-panel',
  imports: [FormsModule, DatePipe, Pager, StatusBadge, UserName],
  templateUrl: './comments-panel.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CommentsPanel {
  readonly project = input.required<ProjectDetail>();
  readonly rev = input(0);
  readonly commentAdded = output<ProjectDetail>();
  readonly conflict = output<void>();

  private readonly api = inject(ApiService);
  private readonly dialogs = inject(DialogService);
  private readonly toast = inject(ToastService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly maxText = MAX_TEXT;
  protected readonly statusLabel = statusLabel;
  protected readonly allStatuses = STATUS_ORDER;

  // ---- form ----
  protected readonly text = signal('');
  protected readonly selectedStatus = signal<Status>('not_started');
  protected readonly submitting = signal(false);
  protected readonly formError = signal('');
  protected readonly completed = computed(() => this.project().status === 'completed');
  protected readonly statusOptions = computed(() => commentStatusOptions(this.project().status));
  protected readonly statusChanged = computed(() => !this.completed() && this.selectedStatus() !== this.project().status);
  protected readonly canSubmit = computed(
    () => !this.submitting() && this.text().length <= MAX_TEXT && (this.text().trim() !== '' || this.statusChanged()),
  );

  // ---- list ----
  protected readonly items = signal<ProjectComment[]>([]);
  protected readonly total = signal(0);
  protected readonly loading = signal(true);
  protected readonly loadError = signal('');
  protected readonly q = signal('');
  protected readonly statusFilter = signal<Status | ''>('');
  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly sort = signal<CommentSortKey>('date');
  protected readonly dir = signal<SortDir>('desc');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(10);
  protected readonly hasFilters = computed(() => this.q().trim() !== '' || this.statusFilter() !== '' || this.from() !== '' || this.to() !== '');

  private readonly projectId = computed(() => this.project().id);
  private seq = 0;
  private debounce: ReturnType<typeof setTimeout> | undefined;
  private lastProjectId: string | null = null;

  constructor() {
    this.destroyRef.onDestroy(() => clearTimeout(this.debounce));

    // The select always starts on "no change" = the current status (also after external changes).
    effect(() => {
      const status = this.project().status;
      untracked(() => this.selectedStatus.set(status));
    });

    effect(() => {
      const id = this.projectId();
      const query = this.query();
      this.rev();
      untracked(() => {
        if (this.lastProjectId !== null && this.lastProjectId !== id) {
          this.resetFilters();
        }
        this.lastProjectId = id;
        void this.load(id, query);
      });
    });
  }

  private query(): CommentListQuery {
    return {
      q: this.q(),
      status: this.statusFilter(),
      from: this.from() ? new Date(`${this.from()}T00:00:00`).toISOString() : '',
      to: this.to() ? new Date(`${this.to()}T23:59:59.999`).toISOString() : '',
      sort: this.sort(),
      dir: this.dir(),
      page: this.page(),
      pageSize: this.pageSize(),
    };
  }

  private async load(id: string, query: CommentListQuery): Promise<void> {
    const seq = ++this.seq;
    try {
      const page = await this.api.comments(id, query);
      if (seq !== this.seq) return;
      this.items.set(page.items);
      this.total.set(page.total);
      this.loadError.set('');
      if (page.page !== query.page) this.page.set(page.page);
    } catch (e) {
      if (seq === this.seq) this.loadError.set(errorMessage(e));
    } finally {
      if (seq === this.seq) this.loading.set(false);
    }
  }

  protected reload(): void {
    void this.load(this.projectId(), this.query());
  }

  // ---- form actions ----

  protected async submit(): Promise<void> {
    if (!this.canSubmit()) return;
    const project = this.project();
    const text = this.text().trim();
    const status = this.statusChanged() ? this.selectedStatus() : undefined;

    if (status === 'completed') {
      const ok = await this.dialogs.confirm({
        title: 'Complete project?',
        message:
          'All tasks will be marked as done and the project will be completed.\n\nCompletion is permanent: a completed project cannot be reopened or edited.',
        confirmLabel: 'Complete project',
      });
      if (!ok) return; // nothing is saved
    }

    this.submitting.set(true);
    this.formError.set('');
    try {
      const res = await this.api.addComment(project.id, { text: text || undefined, status });
      this.text.set('');
      this.commentAdded.emit(res.project);
      this.page.set(1);
      this.reload();
    } catch (e) {
      this.toast.error(errorMessage(e));
      if (e instanceof ApiError && (e.isConflict || e.status === 404)) {
        this.conflict.emit();
      } else {
        this.formError.set(errorMessage(e));
      }
    } finally {
      this.submitting.set(false);
    }
  }

  protected onSelectStatus(event: Event): void {
    this.selectedStatus.set((event.target as HTMLSelectElement).value as Status);
  }

  // ---- list actions (each resets to page 1) ----

  protected onQuery(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    clearTimeout(this.debounce);
    this.debounce = setTimeout(() => {
      this.q.set(value);
      this.page.set(1);
    }, 300);
  }

  protected onStatusFilter(event: Event): void {
    this.statusFilter.set((event.target as HTMLSelectElement).value as Status | '');
    this.page.set(1);
  }

  protected onFrom(event: Event): void {
    this.from.set((event.target as HTMLInputElement).value);
    this.page.set(1);
  }

  protected onTo(event: Event): void {
    this.to.set((event.target as HTMLInputElement).value);
    this.page.set(1);
  }

  protected onSort(event: Event): void {
    this.sort.set((event.target as HTMLSelectElement).value as CommentSortKey);
    this.page.set(1);
  }

  protected onDir(event: Event): void {
    this.dir.set((event.target as HTMLSelectElement).value as SortDir);
    this.page.set(1);
  }

  protected onPageSize(size: number): void {
    this.pageSize.set(size);
    this.page.set(1);
  }

  protected clearFilters(): void {
    clearTimeout(this.debounce);
    this.resetFilters();
  }

  private resetFilters(): void {
    this.q.set('');
    this.statusFilter.set('');
    this.from.set('');
    this.to.set('');
    this.page.set(1);
  }
}
