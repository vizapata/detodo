import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiError } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import { AdminScope, AdminUser } from '../../core/models';
import { DIALOG_DATA, DialogRef } from '../../ui/dialog.service';
import { ModalComponent } from '../../ui/modal';

const USERNAME = /^[A-Za-z0-9._-]{3,40}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Component({
  selector: 'app-create-user-dialog',
  imports: [FormsModule, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal heading="New user">
      <form id="user-form" (ngSubmit)="submit()" novalidate>
        <div class="field">
          <label for="u-username">Username</label>
          <input id="u-username" name="username" maxlength="40" autocomplete="off" autofocus [(ngModel)]="username" />
          @if (username() && !usernameOk()) {
            <span class="text-danger text-sm">3–40 characters: letters, digits, “.”, “_” or “-”.</span>
          }
        </div>
        <div class="field">
          <label for="u-email">Email</label>
          <input id="u-email" name="email" type="email" autocomplete="off" [(ngModel)]="email" />
          @if (email() && !emailOk()) {
            <span class="text-danger text-sm">Enter a valid email address.</span>
          }
        </div>
        <div class="field">
          <label for="u-display">Display name</label>
          <input id="u-display" name="displayName" maxlength="80" autocomplete="off" [(ngModel)]="displayName" />
        </div>
        <div class="field">
          <label for="u-pass">Initial password (min. 8 characters)</label>
          <input id="u-pass" name="password" type="password" autocomplete="new-password" [(ngModel)]="password" />
          @if (password() && password().length < 8) {
            <span class="text-danger text-sm">At least 8 characters.</span>
          }
        </div>
        <fieldset class="field">
          <legend>Scopes</legend>
          @if (scopes.length === 0) {
            <span class="text-muted text-sm">No scopes exist yet.</span>
          }
          @for (s of scopes; track s.slug) {
            <label class="check mb-1 flex" [for]="'u-scope-' + s.slug">
              <input type="checkbox" [id]="'u-scope-' + s.slug" [checked]="selected().has(s.slug)" (change)="toggle(s.slug, $event)" />
              {{ s.name }}
            </label>
          }
        </fieldset>
        @if (error(); as e) {
          <p class="text-danger" role="alert">{{ e }}</p>
        }
      </form>
      <ng-container footer>
        <button type="button" class="btn" (click)="ref.close(undefined)">Cancel</button>
        <button type="submit" form="user-form" class="btn btn-primary" [disabled]="busy() || !valid()">Create user</button>
      </ng-container>
    </app-modal>
  `,
})
export class CreateUserDialog {
  protected readonly scopes = inject(DIALOG_DATA) as AdminScope[];
  protected readonly ref = inject<DialogRef<AdminUser>>(DialogRef);
  private readonly api = inject(ApiService);

  protected readonly username = signal('');
  protected readonly email = signal('');
  protected readonly displayName = signal('');
  protected readonly password = signal('');
  protected readonly selected = signal<ReadonlySet<string>>(new Set());
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected readonly usernameOk = computed(() => USERNAME.test(this.username().trim()));
  protected readonly emailOk = computed(() => EMAIL.test(this.email().trim()));
  protected readonly valid = computed(
    () =>
      this.usernameOk() &&
      this.emailOk() &&
      this.displayName().trim().length > 0 &&
      this.password().length >= 8 &&
      this.password().length <= 128,
  );

  protected toggle(slug: string, event: Event): void {
    const next = new Set(this.selected());
    if ((event.target as HTMLInputElement).checked) next.add(slug);
    else next.delete(slug);
    this.selected.set(next);
  }

  protected async submit(): Promise<void> {
    if (!this.valid() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      this.ref.close(
        await this.api.adminCreateUser({
          username: this.username().trim(),
          email: this.email().trim(),
          displayName: this.displayName().trim(),
          password: this.password(),
          scopeIds: [...this.selected()],
        }),
      );
    } catch (e) {
      this.error.set(e instanceof ApiError ? e.message : 'Could not create the user.');
    } finally {
      this.busy.set(false);
    }
  }
}

@Component({
  selector: 'app-set-password-dialog',
  imports: [FormsModule, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal heading="Set password">
      <form id="pw-form" (ngSubmit)="submit()" novalidate>
        <p>Set a new password for <strong>{{ user.displayName }}</strong> ({{ user.username }}). Their current sessions end.</p>
        <div class="field">
          <label for="pw-new">New password (min. 8 characters)</label>
          <input id="pw-new" name="password" type="password" autocomplete="new-password" autofocus [(ngModel)]="password" />
        </div>
        @if (error(); as e) {
          <p class="text-danger" role="alert">{{ e }}</p>
        }
      </form>
      <ng-container footer>
        <button type="button" class="btn" (click)="ref.close(false)">Cancel</button>
        <button type="submit" form="pw-form" class="btn btn-primary" [disabled]="busy() || password().length < 8 || password().length > 128">Set password</button>
      </ng-container>
    </app-modal>
  `,
})
export class SetPasswordDialog {
  protected readonly user = inject(DIALOG_DATA) as AdminUser;
  protected readonly ref = inject<DialogRef<boolean>>(DialogRef);
  private readonly api = inject(ApiService);

  protected readonly password = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  protected async submit(): Promise<void> {
    if (this.busy() || this.password().length < 8) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.adminSetPassword(this.user.id, this.password());
      this.ref.close(true);
    } catch (e) {
      this.error.set(e instanceof ApiError ? e.message : 'Could not set the password.');
    } finally {
      this.busy.set(false);
    }
  }
}
