import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { errorMessage } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import { AuthService } from '../../core/auth.service';
import { AdminScope, AdminUser } from '../../core/models';
import { DialogService } from '../../ui/dialog.service';
import { ToastService } from '../../ui/toast.service';

@Component({
  selector: 'app-users-tab',
  imports: [DatePipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2>Users</h2>
      <button type="button" class="btn btn-primary" (click)="create()">New user</button>
    </div>
    @if (error(); as e) {
      <p class="text-danger" role="alert">{{ e }}</p>
    }
    @if (loading()) {
      <p class="text-muted" role="status">Loading users…</p>
    } @else {
      <div class="overflow-x-auto rounded-lg border border-border bg-surface">
        <table class="table">
          <caption class="sr-only">Users</caption>
          <thead>
            <tr>
              <th scope="col">User</th>
              <th scope="col">Email</th>
              <th scope="col">Scopes</th>
              <th scope="col">Created</th>
              <th scope="col"><span class="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody>
            @for (u of users(); track u.id) {
              <tr>
                <td data-label="User">
                  <strong>{{ u.displayName }}</strong>
                  <div class="text-muted text-sm">{{ u.username }}</div>
                  @if (u.isAdmin) {
                    <span class="tag">Admin</span>
                  }
                  @if (u.blocked) {
                    <span class="tag border-danger text-danger">Blocked</span>
                  }
                  @if (u.id === meId()) {
                    <span class="tag">You</span>
                  }
                </td>
                <td data-label="Email">{{ u.email }}</td>
                <td data-label="Scopes">
                  <details class="">
                    <summary class="cursor-pointer">{{ u.scopeIds.length }} of {{ scopes().length }} scopes</summary>
                    @if (scopes().length === 0) {
                      <span class="text-muted text-sm">No scopes exist yet.</span>
                    }
                    @for (s of scopes(); track s.slug) {
                      <label class="check mt-1 mr-0 flex text-sm" [for]="'us-' + u.id + '-' + s.slug">
                        <input type="checkbox" [id]="'us-' + u.id + '-' + s.slug" [checked]="u.scopeIds.includes(s.slug)"
                          [disabled]="busyId() === u.id" (change)="toggleScope(u, s, $event)" />
                        {{ s.name }}
                      </label>
                    }
                  </details>
                </td>
                <td data-label="Created">{{ u.createdAt | date: 'mediumDate' }}</td>
                <td class="actions-cell">
                  <button type="button" class="btn btn-sm" (click)="setPassword(u)">Set password</button>
                  @if (u.blocked) {
                    <button type="button" class="btn btn-sm" (click)="unblock(u)">Unblock</button>
                  } @else {
                    <button type="button" class="btn btn-sm" [disabled]="protectedUser(u)" [attr.title]="protectedReason(u, 'blocked')" (click)="block(u)">Block</button>
                  }
                  <button type="button" class="btn btn-sm btn-danger" [disabled]="protectedUser(u)" [attr.title]="protectedReason(u, 'deleted')" (click)="remove(u)">Delete</button>
                </td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
})
export class UsersTab {
  private readonly api = inject(ApiService);
  private readonly auth = inject(AuthService);
  private readonly dialogs = inject(DialogService);
  private readonly toast = inject(ToastService);

  protected readonly users = signal<AdminUser[]>([]);
  protected readonly scopes = signal<AdminScope[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly busyId = signal<string | null>(null);

  protected meId(): string | null {
    return this.auth.me()?.id ?? null;
  }

  constructor() {
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const [users, scopes] = await Promise.all([this.api.adminUsers(), this.api.adminScopes()]);
      this.users.set(users);
      this.scopes.set(scopes);
      this.error.set('');
    } catch (e) {
      this.error.set(errorMessage(e));
    } finally {
      this.loading.set(false);
    }
  }

  /** The admin account can't be blocked or deleted (and nobody can delete their own account). */
  protected protectedUser(u: AdminUser): boolean {
    return u.isAdmin || u.id === this.meId();
  }

  protected protectedReason(u: AdminUser, verb: string): string | null {
    if (u.id === this.meId()) return `You can't have your own account ${verb}.`;
    if (u.isAdmin) return `The admin account can't be ${verb}.`;
    return null;
  }

  private async act(fn: () => Promise<unknown>, success: string, id?: string): Promise<boolean> {
    if (id) this.busyId.set(id);
    try {
      await fn();
      this.toast.success(success);
      return true;
    } catch (e) {
      this.toast.error(errorMessage(e));
      return false;
    } finally {
      this.busyId.set(null);
      await this.load();
    }
  }

  protected async create(): Promise<void> {
    const { CreateUserDialog } = await import('./user-dialogs');
    const user = await this.dialogs.open<AdminUser>(CreateUserDialog, this.scopes());
    if (user) {
      this.toast.success(`User “${user.displayName}” created.`);
      await this.load();
    }
  }

  protected async setPassword(user: AdminUser): Promise<void> {
    const { SetPasswordDialog } = await import('./user-dialogs');
    const ok = await this.dialogs.open<boolean>(SetPasswordDialog, user);
    if (ok) this.toast.success('Password updated.');
  }

  protected async toggleScope(user: AdminUser, scope: AdminScope, event: Event): Promise<void> {
    const checked = (event.target as HTMLInputElement).checked;
    const ok = await this.act(
      () => (checked ? this.api.adminAssignScope(user.id, scope.slug) : this.api.adminUnassignScope(user.id, scope.slug)),
      checked ? `Assigned to ${scope.name}.` : `Removed from ${scope.name}. Their tasks there were unassigned.`,
      user.id,
    );
    if (ok && user.id === this.meId()) await this.auth.refresh();
  }

  protected async block(user: AdminUser): Promise<void> {
    const ok = await this.dialogs.confirm({
      title: 'Block user',
      message: `Block ${user.displayName}? They can't log in and their sessions end. Scope memberships and assigned tasks are kept. You can unblock them later.`,
      confirmLabel: 'Block',
      danger: true,
    });
    if (ok) await this.act(() => this.api.adminBlock(user.id), 'User blocked.');
  }

  protected unblock(user: AdminUser): Promise<boolean> {
    return this.act(() => this.api.adminUnblock(user.id), 'User unblocked.');
  }

  protected async remove(user: AdminUser): Promise<void> {
    const ok = await this.dialogs.confirm({
      title: 'Delete user',
      message: `Permanently delete ${user.displayName} (${user.username})?\n\nTheir assigned tasks become unassigned. Their name stays as plain text “(removed)” on projects, tasks and comments they created. This cannot be undone.`,
      confirmLabel: 'Delete user',
      danger: true,
    });
    if (ok) await this.act(() => this.api.adminDeleteUser(user.id), 'User deleted.');
  }
}
