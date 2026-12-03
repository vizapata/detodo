import { CdkDrag, CdkDragDrop, CdkDragHandle, CdkDropList, moveItemInArray } from '@angular/cdk/drag-drop';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiError, errorMessage } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { ProjectDetail, ScopeMember, Task, TaskResult, TaskSnapshot } from '../../core/models';
import { DialogService } from '../../ui/dialog.service';
import { ToastService } from '../../ui/toast.service';
import { UserName } from '../../ui/user-name';

interface UndoEntry {
  key: number;
  title: string;
  snapshot: TaskSnapshot;
}

/**
 * Checklist of tasks. All status-dependent decisions are made by the server; this component only
 * reacts to the TaskResult (completion prompt, auto-start) and to 409 conflicts.
 */
@Component({
  selector: 'app-tasks-panel',
  imports: [FormsModule, CdkDropList, CdkDrag, CdkDragHandle, UserName],
  templateUrl: './tasks-panel.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TasksPanel {
  readonly project = input.required<ProjectDetail>();
  /** Changes whenever the parent wants the list reloaded. */
  readonly rev = input(0);
  readonly projectChanged = output<ProjectDetail>();
  readonly conflict = output<void>();

  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly dialogs = inject(DialogService);
  private readonly toast = inject(ToastService);

  protected readonly tasks = signal<Task[]>([]);
  protected readonly members = signal<ScopeMember[]>([]);
  protected readonly showArchived = signal(false);
  protected readonly loading = signal(true);
  protected readonly loadError = signal('');
  protected readonly busy = signal(false);
  protected readonly newTitle = signal('');
  protected readonly editingId = signal<string | null>(null);
  protected readonly editTitle = signal('');
  protected readonly undo = signal<UndoEntry[]>([]);

  protected readonly meId = computed(() => this.auth.me()?.id ?? null);
  protected readonly readOnly = computed(() => this.project().status === 'completed');
  protected readonly hasDoneActive = computed(() => this.tasks().some((t) => t.done && !t.archived));
  protected readonly hasArchived = computed(() => this.tasks().some((t) => t.archived));
  protected readonly newTitleError = computed(() =>
    this.newTitle().trim().length > 200 ? 'Task title can have at most 200 characters.' : '',
  );
  private readonly projectId = computed(() => this.project().id);
  private readonly scopeId = computed(() => this.project().scopeId);
  private readonly editInput = viewChild<ElementRef<HTMLInputElement>>('editInput');

  private undoKey = 0;
  private loadedScope: string | null = null;
  private seq = 0;

  constructor() {
    effect(() => {
      const id = this.projectId();
      const scope = this.scopeId();
      const archived = this.showArchived();
      this.rev();
      untracked(() => {
        if (this.loadedScope !== scope || this.tasks().some((t) => t.projectId !== id)) {
          this.editingId.set(null);
          this.undo.set([]); // the undo toast is lost on navigation
        }
        void this.load(id, scope, archived);
      });
    });
    // Undo is never offered once the project is completed.
    effect(() => {
      if (this.readOnly()) untracked(() => this.undo.set([]));
    });
    effect(() => {
      this.editInput()?.nativeElement.focus();
    });
  }

  private async load(id: string, scope: string, includeArchived: boolean): Promise<void> {
    const seq = ++this.seq;
    try {
      const needMembers = this.loadedScope !== scope || this.members().length === 0;
      const [tasks, members] = await Promise.all([
        this.api.tasks(id, includeArchived),
        needMembers ? this.api.members(scope) : Promise.resolve(this.members()),
      ]);
      if (seq !== this.seq) return;
      this.tasks.set(tasks);
      this.members.set(members);
      this.loadedScope = scope;
      this.loadError.set('');
    } catch (e) {
      if (seq === this.seq) this.loadError.set(errorMessage(e));
    } finally {
      if (seq === this.seq) this.loading.set(false);
    }
  }

  protected reload(): Promise<void> {
    return this.load(this.projectId(), this.scopeId(), this.showArchived());
  }

  // ---- central mutation runner ---------------------------------------------------------------

  /** Runs a mutation, then handles auto-start, the completion prompt and errors. Returns the final project. */
  private async run(fn: () => Promise<TaskResult>): Promise<{ result: TaskResult; project: ProjectDetail } | null> {
    if (this.busy()) return null;
    this.busy.set(true);
    try {
      const result = await fn();
      let project = result.project;
      this.publish(project);
      if (result.autoStarted) this.toast.info('Project started automatically.');
      if (result.completionPrompt) {
        project = await this.promptCompletion(project);
      }
      await this.reload();
      return { result, project };
    } catch (e) {
      await this.onError(e);
      return null;
    } finally {
      this.busy.set(false);
    }
  }

  private publish(next: ProjectDetail): void {
    const cur = this.project();
    if (
      cur.status !== next.status ||
      cur.doneCount !== next.doneCount ||
      cur.taskCount !== next.taskCount ||
      cur.completedAt !== next.completedAt ||
      cur.startedAt !== next.startedAt
    ) {
      this.projectChanged.emit(next);
    }
  }

  private async promptCompletion(project: ProjectDetail): Promise<ProjectDetail> {
    const accept = await this.dialogs.confirm({
      title: 'Complete project?',
      message:
        'All tasks are done. Do you want to mark the project as completed?\n\nCompletion is permanent: a completed project cannot be reopened or edited.',
      confirmLabel: 'Complete project',
      cancelLabel: 'Keep in progress',
    });
    if (!accept) return project;
    try {
      const completed = await this.api.completeProject(project.id);
      this.projectChanged.emit(completed);
      this.toast.success('Project completed.');
      return completed;
    } catch (e) {
      await this.onError(e);
      return project;
    }
  }

  private async onError(e: unknown): Promise<void> {
    this.toast.error(errorMessage(e));
    if (e instanceof ApiError && (e.isConflict || e.status === 404)) {
      this.conflict.emit(); // parent refreshes project, tasks and comments
    } else {
      await this.reload();
    }
  }

  // ---- actions -------------------------------------------------------------------------------

  protected async add(): Promise<void> {
    const title = this.newTitle().trim();
    if (!title || this.newTitleError() || this.readOnly()) return;
    const res = await this.run(() => this.api.addTask(this.project().id, title));
    if (res) this.newTitle.set('');
  }

  protected toggle(task: Task, event: Event): void {
    const done = (event.target as HTMLInputElement).checked;
    void this.run(() => this.api.patchTask(this.project().id, task.id, { done }));
  }

  protected startEdit(task: Task): void {
    this.editingId.set(task.id);
    this.editTitle.set(task.title);
  }

  protected cancelEdit(): void {
    this.editingId.set(null);
  }

  protected async saveEdit(task: Task): Promise<void> {
    const title = this.editTitle().trim();
    if (this.editingId() !== task.id) return;
    if (!title || title.length > 200) {
      this.toast.error('Task title is required and can have at most 200 characters.');
      return;
    }
    if (title === task.title) {
      this.editingId.set(null);
      return;
    }
    const res = await this.run(() => this.api.patchTask(this.project().id, task.id, { title }));
    if (res) this.editingId.set(null);
  }

  protected assign(task: Task, event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    void this.run(() => this.api.patchTask(this.project().id, task.id, { assigneeId: value === '' ? null : value }));
  }

  protected assigneeKnown(task: Task): boolean {
    return !task.assignee?.id || this.members().some((m) => m.id === task.assignee?.id);
  }

  protected async remove(task: Task): Promise<void> {
    const res = await this.run(() => this.api.deleteTask(this.project().id, task.id));
    if (res?.result.snapshot && res.project.status !== 'completed') {
      const entry: UndoEntry = { key: ++this.undoKey, title: task.title, snapshot: res.result.snapshot };
      this.undo.update((list) => [...list, entry]);
    }
  }

  protected async undoDelete(entry: UndoEntry): Promise<void> {
    this.undo.update((list) => list.filter((u) => u.key !== entry.key));
    const res = await this.run(() => this.api.restoreTask(this.project().id, entry.snapshot));
    if (res) this.toast.success('Task restored.');
  }

  protected dismissUndo(entry: UndoEntry): void {
    this.undo.update((list) => list.filter((u) => u.key !== entry.key));
  }

  protected archive(task: Task): void {
    void this.run(() => this.api.archiveTask(this.project().id, task.id));
  }

  protected unarchive(task: Task): void {
    void this.run(() => this.api.unarchiveTask(this.project().id, task.id));
  }

  protected async cleanup(): Promise<void> {
    const res = await this.run(() => this.api.cleanupTasks(this.project().id));
    if (res) this.toast.info(`Archived ${res.result.affected ?? 0} task(s).`);
  }

  protected async unarchiveAll(): Promise<void> {
    const res = await this.run(() => this.api.unarchiveAllTasks(this.project().id));
    if (res) this.toast.info(`Unarchived ${res.result.affected ?? 0} task(s).`);
  }

  protected setShowArchived(event: Event): void {
    this.showArchived.set((event.target as HTMLInputElement).checked);
  }

  // ---- drag & drop -----------------------------------------------------------------------------

  protected canDrag(task: Task): boolean {
    return !this.readOnly() && !task.archived && this.editingId() !== task.id && !this.busy();
  }

  protected drop(event: CdkDragDrop<Task[]>): void {
    this.moveTo(event.previousIndex, event.currentIndex);
  }

  protected onHandleKey(event: KeyboardEvent, index: number): void {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    const target = event.key === 'ArrowUp' ? index - 1 : index + 1;
    if (target < 0 || target >= this.tasks().length) return;
    this.moveTo(index, target);
  }

  private moveTo(from: number, to: number): void {
    if (from === to) return;
    const previous = this.tasks();
    const list = [...previous];
    const task = list[from];
    if (!task || task.archived || this.readOnly()) return;
    moveItemInArray(list, from, to);
    const afterTaskId = to === 0 ? null : list[to - 1].id;
    this.tasks.set(list); // optimistic; run() reloads the authoritative order afterwards
    void this.run(() => this.api.moveTask(this.project().id, task.id, afterTaskId));
  }
}
