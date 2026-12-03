import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from './core/auth.service';
import { DialogService } from './ui/dialog.service';
import { ToastHost } from './ui/toast-host';
import { ToastService } from './ui/toast.service';
import { errorMessage } from './core/api-error';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, ToastHost],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="skip-link" href="#main">Skip to content</a>
    <header class="app-header">
      <a class="brand" routerLink="/dashboard">detodo</a>
      @if (auth.me(); as me) {
        <nav class="app-nav" aria-label="Main">
          <a routerLink="/dashboard" routerLinkActive="active">Dashboard</a>
          @if (me.isAdmin) {
            <a routerLink="/admin" routerLinkActive="active">Admin</a>
          }
        </nav>
        <details class="user-menu" #menu>
          <summary aria-label="User menu">{{ me.displayName }}</summary>
          <div class="user-menu-panel">
            <p class="muted small">{{ me.username }} · {{ me.email }}</p>
            <button type="button" class="btn small" (click)="menu.open = false; changePassword()">Change password</button>
            <button type="button" class="btn small" (click)="menu.open = false; logout()">Log out</button>
          </div>
        </details>
      }
    </header>
    <main id="main" class="app-main" tabindex="-1"><router-outlet /></main>
    <app-toast-host />
  `,
})
export class App {
  protected readonly auth = inject(AuthService);
  private readonly dialogs = inject(DialogService);
  private readonly toast = inject(ToastService);

  protected async changePassword(): Promise<void> {
    const { ChangePasswordDialog } = await import('./features/login/change-password-dialog');
    const ok = await this.dialogs.open<boolean>(ChangePasswordDialog);
    if (ok) this.toast.success('Password changed.');
  }

  protected async logout(): Promise<void> {
    try {
      await this.auth.logout();
    } catch (e) {
      this.toast.error(errorMessage(e));
    }
  }
}
