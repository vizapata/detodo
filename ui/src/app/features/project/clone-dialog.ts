import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiError } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import { cloneTitle } from '../../core/format';
import { ProjectDetail, ScopeRef } from '../../core/models';
import { DIALOG_DATA, DialogRef } from '../../ui/dialog.service';
import { ModalComponent } from '../../ui/modal';

export interface CloneDialogData {
  project: ProjectDetail;
  scopes: ScopeRef[];
}

export type CloneResult = ProjectDetail;

@Component({
  selector: 'app-clone-dialog',
  imports: [FormsModule, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal heading="Clone project">
      <form id="clone-form" (ngSubmit)="submit()" novalidate>
        <p class="text-muted text-sm">Tasks are copied (not done, unassigned, unarchived). Comments are not copied.</p>
        <div class="field">
          <label for="cl-title">Title</label>
          <input id="cl-title" name="title" maxlength="120" autofocus required [(ngModel)]="title" />
          @if (availabilityError(); as e) {
            <span class="text-danger text-sm">{{ e }}</span>
          } @else if (checking()) {
            <span class="text-muted text-sm">Checking title…</span>
          }
        </div>
        <div class="field">
          <label for="cl-scope">Target scope</label>
          <select id="cl-scope" name="scope" [ngModel]="scopeId()" (ngModelChange)="scopeId.set($event)">
            @for (s of data.scopes; track s.slug) {
              <option [value]="s.slug">{{ s.name }}</option>
            }
          </select>
        </div>
        @if (error(); as e) {
          <p class="text-danger" role="alert">{{ e }}</p>
        }
      </form>
      <ng-container footer>
        <button type="button" class="btn" (click)="ref.close(undefined)">Cancel</button>
        <button type="submit" form="clone-form" class="btn btn-primary" [disabled]="busy() || !title().trim() || !!availabilityError()">Clone</button>
      </ng-container>
    </app-modal>
  `,
})
export class CloneDialog {
  protected readonly data = inject(DIALOG_DATA) as CloneDialogData;
  protected readonly ref = inject<DialogRef<CloneResult>>(DialogRef);
  private readonly api = inject(ApiService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly title = signal(cloneTitle(this.data.project.title));
  protected readonly scopeId = signal(this.data.project.scopeId);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly checking = signal(false);
  private readonly taken = signal(false);
  private readonly serverDuplicate = signal('');
  protected readonly availabilityError = computed(() =>
    this.serverDuplicate() || (this.taken() ? 'A project with this title already exists in the selected scope.' : ''),
  );

  private timer: ReturnType<typeof setTimeout> | undefined;
  private seq = 0;

  constructor() {
    this.destroyRef.onDestroy(() => clearTimeout(this.timer));
    // Re-run the uniqueness check whenever the title or the target scope changes (debounced).
    effect(() => {
      const title = this.title().trim();
      const scope = this.scopeId();
      untracked(() => this.scheduleCheck(title, scope));
    });
  }

  private scheduleCheck(title: string, scope: string): void {
    clearTimeout(this.timer);
    this.serverDuplicate.set('');
    this.taken.set(false);
    if (!title) {
      this.checking.set(false);
      return;
    }
    this.checking.set(true);
    const seq = ++this.seq;
    this.timer = setTimeout(async () => {
      try {
        const available = await this.api.titleAvailable(scope, title);
        if (seq !== this.seq) return;
        this.taken.set(!available);
      } catch {
        /* the server enforces uniqueness on save anyway */
      } finally {
        if (seq === this.seq) this.checking.set(false);
      }
    }, 300);
  }

  protected async submit(): Promise<void> {
    const title = this.title().trim();
    if (!title || this.busy() || this.availabilityError()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      this.ref.close(await this.api.cloneProject(this.data.project.id, title, this.scopeId()));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'DUPLICATE_TITLE') this.serverDuplicate.set(e.message);
      else this.error.set(e instanceof ApiError ? e.message : 'Could not clone the project.');
    } finally {
      this.busy.set(false);
    }
  }
}
