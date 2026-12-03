import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiError } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import { ProjectDetail } from '../../core/models';
import { DIALOG_DATA, DialogRef } from '../../ui/dialog.service';
import { ModalComponent } from '../../ui/modal';

export interface NewProjectData {
  scopeId: string;
  scopeName: string;
}

@Component({
  selector: 'app-new-project-dialog',
  imports: [FormsModule, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal heading="New project">
      <form id="new-project-form" (ngSubmit)="submit()" novalidate>
        <p class="text-muted text-sm">Scope: {{ data.scopeName }}</p>
        <div class="field">
          <label for="np-title">Title</label>
          <input id="np-title" name="title" maxlength="120" autofocus required [(ngModel)]="title" [attr.aria-invalid]="titleError() ? 'true' : null" />
          @if (titleError(); as e) {
            <span class="text-danger text-sm">{{ e }}</span>
          }
        </div>
        <div class="field">
          <label for="np-desc">Description (optional)</label>
          <textarea id="np-desc" name="description" rows="4" maxlength="2000" [(ngModel)]="description"></textarea>
          <span class="text-muted text-sm text-right">{{ description().length }}/2000</span>
        </div>
        @if (error(); as e) {
          <p class="text-danger" role="alert">{{ e }}</p>
        }
      </form>
      <ng-container footer>
        <button type="button" class="btn" (click)="ref.close(undefined)">Cancel</button>
        <button type="submit" form="new-project-form" class="btn btn-primary" [disabled]="busy() || !title().trim()">Create project</button>
      </ng-container>
    </app-modal>
  `,
})
export class NewProjectDialog {
  protected readonly data = inject(DIALOG_DATA) as NewProjectData;
  protected readonly ref = inject<DialogRef<ProjectDetail>>(DialogRef);
  private readonly api = inject(ApiService);

  protected readonly title = signal('');
  protected readonly description = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private readonly serverTitleError = signal('');
  protected readonly titleError = computed(() => {
    if (this.serverTitleError()) return this.serverTitleError();
    return this.title().trim().length > 120 ? 'Title can have at most 120 characters.' : '';
  });

  protected async submit(): Promise<void> {
    const title = this.title().trim();
    if (!title || this.busy() || this.titleError()) return;
    this.busy.set(true);
    this.error.set('');
    this.serverTitleError.set('');
    try {
      const project = await this.api.createProject(this.data.scopeId, title, this.description().trim());
      this.ref.close(project);
    } catch (e) {
      if (e instanceof ApiError && e.code === 'DUPLICATE_TITLE') this.serverTitleError.set(e.message);
      else this.error.set(e instanceof ApiError ? e.message : 'Could not create the project.');
    } finally {
      this.busy.set(false);
    }
  }
}
