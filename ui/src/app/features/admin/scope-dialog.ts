import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiError } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import { AdminScope } from '../../core/models';
import { DIALOG_DATA, DialogRef } from '../../ui/dialog.service';
import { ModalComponent } from '../../ui/modal';

export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function slugify(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/g, '');
}

/** Creates a scope, or renames one when `scope` is given (the slug is immutable). */
@Component({
  selector: 'app-scope-dialog',
  imports: [FormsModule, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal [heading]="scope ? 'Rename scope' : 'New scope'">
      <form id="scope-form" (ngSubmit)="submit()" novalidate>
        <div class="field">
          <label for="sc-name">Display name</label>
          <input id="sc-name" name="name" maxlength="80" autofocus required [ngModel]="name()" (ngModelChange)="onName($event)" />
        </div>
        <div class="field">
          <label for="sc-slug">Slug</label>
          <input id="sc-slug" name="slug" maxlength="40" [readOnly]="!!scope" [ngModel]="slug()" (ngModelChange)="onSlug($event)"
            aria-describedby="sc-slug-help" [attr.aria-invalid]="slugError() ? 'true' : null" />
          <span id="sc-slug-help" class="text-muted text-sm">
            {{ scope ? 'The slug cannot be changed.' : 'Lowercase letters, digits and hyphens. Cannot be changed later.' }}
          </span>
          @if (slugError(); as e) {
            <span class="text-danger text-sm">{{ e }}</span>
          }
        </div>
        @if (error(); as e) {
          <p class="text-danger" role="alert">{{ e }}</p>
        }
      </form>
      <ng-container footer>
        <button type="button" class="btn" (click)="ref.close(undefined)">Cancel</button>
        <button type="submit" form="scope-form" class="btn btn-primary" [disabled]="busy() || !name().trim() || !!slugError() || !slug()">
          {{ scope ? 'Save' : 'Create scope' }}
        </button>
      </ng-container>
    </app-modal>
  `,
})
export class ScopeDialog {
  protected readonly scope = inject(DIALOG_DATA) as AdminScope | undefined;
  protected readonly ref = inject<DialogRef<AdminScope>>(DialogRef);
  private readonly api = inject(ApiService);

  protected readonly name = signal(this.scope?.name ?? '');
  protected readonly slug = signal(this.scope?.slug ?? '');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  private slugTouched = false;
  protected readonly slugError = computed(() => {
    const s = this.slug();
    if (!s || this.scope) return '';
    if (s.length > 40) return 'At most 40 characters.';
    return SLUG_PATTERN.test(s) ? '' : 'Use lowercase letters, digits and single hyphens between them.';
  });

  protected onName(value: string): void {
    this.name.set(value);
    if (!this.scope && !this.slugTouched) this.slug.set(slugify(value));
  }

  protected onSlug(value: string): void {
    this.slugTouched = true;
    this.slug.set(value);
  }

  protected async submit(): Promise<void> {
    if (this.busy() || !this.name().trim() || this.slugError()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const name = this.name().trim();
      const result = this.scope
        ? await this.api.adminRenameScope(this.scope.slug, name)
        : await this.api.adminCreateScope(name, this.slug());
      this.ref.close(result);
    } catch (e) {
      this.error.set(e instanceof ApiError ? e.message : 'Could not save the scope.');
    } finally {
      this.busy.set(false);
    }
  }
}
