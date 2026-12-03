import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiError } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import { ProjectDetail } from '../../core/models';
import { DIALOG_DATA, DialogRef } from '../../ui/dialog.service';
import { ModalComponent } from '../../ui/modal';

export type EditProjectResult = ProjectDetail | 'conflict';

@Component({
  selector: 'app-edit-project-dialog',
  imports: [FormsModule, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal heading="Edit project">
      <form id="edit-project-form" (ngSubmit)="submit()" novalidate>
        <div class="field">
          <label for="ep-title">Title</label>
          <input id="ep-title" name="title" maxlength="120" autofocus required [(ngModel)]="title" />
          @if (titleError(); as e) {
            <span class="text-danger text-sm">{{ e }}</span>
          }
        </div>
        <div class="field">
          <label for="ep-desc">Description</label>
          <textarea id="ep-desc" name="description" rows="5" maxlength="2000" [(ngModel)]="description"></textarea>
          <span class="text-muted text-sm text-right">{{ description().length }}/2000</span>
        </div>
        @if (error(); as e) {
          <p class="text-danger" role="alert">{{ e }}</p>
        }
      </form>
      <ng-container footer>
        <button type="button" class="btn" (click)="ref.close(undefined)">Cancel</button>
        <button type="submit" form="edit-project-form" class="btn btn-primary" [disabled]="busy() || !changed() || !title().trim()">Save</button>
      </ng-container>
    </app-modal>
  `,
})
export class EditProjectDialog {
  private readonly project = inject(DIALOG_DATA) as ProjectDetail;
  protected readonly ref = inject<DialogRef<EditProjectResult>>(DialogRef);
  private readonly api = inject(ApiService);

  protected readonly title = signal(this.project.title);
  protected readonly description = signal(this.project.description);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private readonly serverTitleError = signal('');
  protected readonly titleError = computed(() => this.serverTitleError());
  protected readonly changed = computed(
    () => this.title().trim() !== this.project.title || this.description().trim() !== this.project.description,
  );

  protected async submit(): Promise<void> {
    const title = this.title().trim();
    if (!title || this.busy() || !this.changed()) return;
    this.busy.set(true);
    this.error.set('');
    this.serverTitleError.set('');
    try {
      this.ref.close(await this.api.updateProject(this.project.id, { title, description: this.description().trim() }));
    } catch (e) {
      if (e instanceof ApiError && e.code === 'DUPLICATE_TITLE') this.serverTitleError.set(e.message);
      else if (e instanceof ApiError && e.isConflict) this.ref.close('conflict');
      else this.error.set(e instanceof ApiError ? e.message : 'Could not save the project.');
    } finally {
      this.busy.set(false);
    }
  }
}
