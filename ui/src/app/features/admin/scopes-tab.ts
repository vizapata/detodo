import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { errorMessage } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { AdminScope } from '../../core/models';
import { DialogService } from '../../ui/dialog.service';
import { ToastService } from '../../ui/toast.service';

@Component({
  selector: 'app-scopes-tab',
  imports: [DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2>Scopes</h2>
      <button type="button" class="btn btn-primary" (click)="create()">New scope</button>
    </div>
    @if (error(); as e) {
      <p class="text-danger" role="alert">{{ e }}</p>
    }
    @if (loading()) {
      <p class="text-muted" role="status">Loading scopes…</p>
    } @else if (scopes().length === 0) {
      <div class="card px-4 py-7 text-center"><p>No scopes yet. Create the first one.</p></div>
    } @else {
      <div class="overflow-x-auto rounded-lg border border-border bg-surface">
        <table class="table">
          <caption class="sr-only">Scopes</caption>
          <thead>
            <tr><th scope="col">Name</th><th scope="col">Slug</th><th scope="col">Created</th><th scope="col"><span class="sr-only">Actions</span></th></tr>
          </thead>
          <tbody>
            @for (s of scopes(); track s.slug) {
              <tr>
                <td data-label="Name">{{ s.name }}</td>
                <td data-label="Slug"><code>{{ s.slug }}</code></td>
                <td data-label="Created">{{ s.createdAt | date: 'mediumDate' }}</td>
                <td class="actions-cell">
                  <button type="button" class="btn btn-sm" (click)="rename(s)">Rename</button>
                  <button type="button" class="btn btn-sm btn-danger" (click)="remove(s)">Delete</button>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
})
export class ScopesTab {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly dialogs = inject(DialogService);
  private readonly toast = inject(ToastService);

  protected readonly scopes = signal<AdminScope[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal('');

  constructor() {
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      this.scopes.set(await this.api.adminScopes());
      this.error.set('');
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  protected async create(): Promise<void> {
    const { ScopeDialog } = await import('./scope-dialog');
    const created = await this.dialogs.open<AdminScope>(ScopeDialog);
    if (created) {
      this.toast.success(`Scope “${created.name}” created.`);
      await this.load();
    }
  }

  protected async rename(scope: AdminScope): Promise<void> {
    const { ScopeDialog } = await import('./scope-dialog');
    const updated = await this.dialogs.open<AdminScope>(ScopeDialog, scope);
    if (updated) {
      this.toast.success('Scope renamed.');
      await this.load();
      void this.auth.refresh();
    }
  }

  protected async remove(scope: AdminScope): Promise<void> {
    const ok = await this.dialogs.confirm({
      title: 'Delete scope',
      message: `Delete scope “${scope.name}” (${scope.slug})?\n\nThis is only possible when the scope has no projects. Users lose their membership of it.`,
      confirmLabel: 'Delete scope',
      danger: true,
    });
    if (!ok) return;
    try {
      await this.api.adminDeleteScope(scope.slug);
      this.toast.success('Scope deleted.');
      await this.load();
      void this.auth.refresh();
    } catch (e) {
      // SCOPE_NOT_EMPTY and others carry a readable server message
      this.toast.error(errorMessage(e));
    }
  }
}
