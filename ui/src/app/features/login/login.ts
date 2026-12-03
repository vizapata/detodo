import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { ApiError } from '../../core/api-error';
import { AuthService } from '../../core/auth.service';
import { DashboardState } from '../../core/dashboard-state.service';

@Component({
  selector: 'app-login',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="card mx-auto my-10 max-w-105">
      <h1>Sign in to detodo</h1>
      <form (ngSubmit)="submit()" novalidate>
        <div class="field">
          <label for="login">Username or email</label>
          <input id="login" name="login" autocomplete="username" required autofocus [(ngModel)]="login" />
        </div>
        <div class="field">
          <label for="password">Password</label>
          <input id="password" name="password" type="password" autocomplete="current-password" required [(ngModel)]="password" />
        </div>
        @if (error(); as e) {
          <p class="text-danger" role="alert">{{ e }}</p>
        }
        <button class="btn btn-primary" type="submit" [disabled]="busy() || !login().trim() || !password()">
          {{ busy() ? 'Signing in…' : 'Sign in' }}
        </button>
      </form>
      <p class="text-muted text-sm">There is no self-registration. Ask your administrator for an account or a password reset.</p>
    </section>
  `,
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly dashboard = inject(DashboardState);

  protected readonly login = signal('');
  protected readonly password = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal('');

  constructor() {
    if (this.auth.me()) void this.router.navigate(['/dashboard']);
  }

  protected async submit(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.auth.login(this.login().trim(), this.password());
      this.dashboard.reset();
      await this.router.navigate(['/dashboard']);
    } catch (e) {
      this.error.set(this.messageFor(e));
    } finally {
      this.busy.set(false);
    }
  }

  private messageFor(e: unknown): string {
    if (e instanceof ApiError) {
      if (e.code === 'INVALID_CREDENTIALS') return 'Invalid username/email or password.';
      if (e.code === 'ACCOUNT_BLOCKED') return 'This account is blocked. Contact your administrator.';
      if (e.code === 'RATE_LIMITED') return 'Too many attempts. Wait a few minutes and try again.';
      return e.message;
    }
    return 'Sign-in failed.';
  }
}
