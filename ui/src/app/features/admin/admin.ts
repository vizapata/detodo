import { ChangeDetectionStrategy, Component, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ScopesTab } from './scopes-tab';
import { UsersTab } from './users-tab';

@Component({
  selector: 'app-admin',
  imports: [RouterLink, ScopesTab, UsersTab],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="">
      <div class="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h1>Administration</h1>
        <a routerLink="/dashboard">← Back to dashboard</a>
      </div>
      <p class="text-muted text-sm">
        The admin area manages scopes and users. For project work the admin is a regular user and only sees scopes they are assigned to.
      </p>
      <div class="mb-4 flex gap-1 border-b border-border" role="tablist" aria-label="Admin sections">
        <button type="button" role="tab" id="tab-scopes" class="tab" [attr.aria-selected]="tab() === 'scopes'"
          aria-controls="admin-panel" (click)="tab.set('scopes')">Scopes</button>
        <button type="button" role="tab" id="tab-users" class="tab" [attr.aria-selected]="tab() === 'users'"
          aria-controls="admin-panel" (click)="tab.set('users')">Users</button>
      </div>
      <div id="admin-panel" role="tabpanel" [attr.aria-labelledby]="'tab-' + tab()">
        @if (tab() === 'scopes') {
          <app-scopes-tab />
        } @else {
          <app-users-tab />
        }
      </div>
    </section>
  `,
})
export class AdminPage {
  protected readonly tab = signal<'scopes' | 'users'>('scopes');
}
