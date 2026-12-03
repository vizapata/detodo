import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ApiError } from '../../core/api-error';
import { ApiService } from '../../core/api.service';
import { DialogRef } from '../../ui/dialog.service';
import { ModalComponent } from '../../ui/modal';

@Component({
  selector: 'app-change-password-dialog',
  imports: [FormsModule, ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal heading="Change password">
      <form id="change-password-form" (ngSubmit)="submit()" novalidate>
        <div class="field">
          <label for="cp-current">Current password</label>
          <input id="cp-current" name="current" type="password" autocomplete="current-password" autofocus [(ngModel)]="current" />
        </div>
        <div class="field">
          <label for="cp-new">New password (min. 8 characters)</label>
          <input id="cp-new" name="new" type="password" autocomplete="new-password" [(ngModel)]="next" />
        </div>
        <div class="field">
          <label for="cp-confirm">Repeat new password</label>
          <input id="cp-confirm" name="confirm" type="password" autocomplete="new-password" [(ngModel)]="confirm" />
          @if (confirm() && next() !== confirm()) {
            <span class="text-danger text-sm">Passwords do not match.</span>
          }
        </div>
        @if (error(); as e) {
          <p class="text-danger" role="alert">{{ e }}</p>
        }
      </form>
      <ng-container footer>
        <button type="button" class="btn" (click)="ref.close(false)">Cancel</button>
        <button type="submit" form="change-password-form" class="btn btn-primary" [disabled]="!valid() || busy()">Change password</button>
      </ng-container>
    </app-modal>
  `,
})
export class ChangePasswordDialog {
  private readonly api = inject(ApiService);
  protected readonly ref = inject<DialogRef<boolean>>(DialogRef);

  protected readonly current = signal('');
  protected readonly next = signal('');
  protected readonly confirm = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly valid = computed(
    () => this.current() !== '' && this.next().length >= 8 && this.next().length <= 128 && this.next() === this.confirm(),
  );

  protected async submit(): Promise<void> {
    if (!this.valid() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.api.changePassword(this.current(), this.next());
      this.ref.close(true);
    } catch (e) {
      this.error.set(e instanceof ApiError ? e.message : 'Could not change the password.');
    } finally {
      this.busy.set(false);
    }
  }
}
