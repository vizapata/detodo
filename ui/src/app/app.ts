import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from './core/auth.service';
import { THEME_CHOICES, ThemeChoice, ThemeService } from './core/theme.service';
import { DialogService } from './ui/dialog.service';
import { ToastHost } from './ui/toast-host';
import { ToastService } from './ui/toast.service';
import { errorMessage } from './core/api-error';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, ToastHost],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a class="absolute top-0 -left-[999px] z-100 bg-primary px-3 py-2 text-on-primary focus:top-2 focus:left-2" href="#main">Skip to content</a>
    <header class="sticky top-0 z-10 flex items-center gap-4 border-b border-border bg-surface px-4 py-2.5 max-sm:flex-wrap max-sm:gap-2">
      <a class="text-xl font-bold text-fg no-underline" routerLink="/dashboard">detodo</a>
      @if (auth.me(); as me) {
        <nav class="flex flex-1 gap-3" aria-label="Main">
          <a class="rounded-md px-2 py-1 text-muted no-underline hover:bg-surface-2 hover:text-fg" routerLink="/dashboard" routerLinkActive="bg-surface-2! text-fg!">Dashboard</a>
          @if (me.isAdmin) {
            <a class="rounded-md px-2 py-1 text-muted no-underline hover:bg-surface-2 hover:text-fg" routerLink="/admin" routerLinkActive="bg-surface-2! text-fg!">Admin</a>
          }
        </nav>
        <details class="relative" #menu>
          <summary class="max-w-[40vw] cursor-pointer list-none truncate rounded-full border border-border px-2.5 py-1 [&::-webkit-details-marker]:hidden" aria-label="User menu">{{ me.displayName }}</summary>
          <div class="absolute top-[calc(100%+6px)] right-0 flex min-w-55 flex-col gap-2 rounded-lg border border-border bg-surface p-3 shadow-[0_8px_24px_rgb(0_0_0/0.15)]">
            <p class="text-muted text-sm">{{ me.username }} · {{ me.email }}</p>
            <label class="flex items-center justify-between gap-2 text-sm font-semibold" for="theme-select">
              Theme
              <select id="theme-select" class="px-1.5 py-[3px] font-normal" (change)="onTheme($event)">
                @for (c of themeChoices; track c.value) {
                  <option [value]="c.value" [selected]="c.value === theme.choice()">{{ c.label }}</option>
                }
              </select>
            </label>
            <button type="button" class="btn btn-sm" (click)="menu.open = false; changePassword()">Change password</button>
            <button type="button" class="btn btn-sm" (click)="menu.open = false; logout()">Log out</button>
          </div>
        </details>
      }
    </header>
    <main id="main" class="mx-auto max-w-[1100px] px-4 pt-5 pb-15" tabindex="-1"><router-outlet /></main>
    <app-toast-host />
  `,
})
export class App {
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  protected readonly themeChoices = THEME_CHOICES;
  private readonly dialogs = inject(DialogService);
  private readonly toast = inject(ToastService);

  protected onTheme(event: Event): void {
    this.theme.set((event.target as HTMLSelectElement).value as ThemeChoice);
  }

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
