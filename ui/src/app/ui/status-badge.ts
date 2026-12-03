import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { Status } from '../core/models';
import { statusLabel } from '../core/status';

/** Status pill: colour + icon + text (never colour only). */
@Component({
  selector: 'app-status-badge',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="badge" [class]="'badge status-' + status()">
      <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false">
        @switch (status()) {
          @case ('not_started') {
            <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="2" />
          }
          @case ('in_progress') {
            <path d="M5 3.5v9l7-4.5z" fill="currentColor" />
          }
          @case ('blocked') {
            <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="2" />
            <path d="M4 12L12 4" stroke="currentColor" stroke-width="2" />
          }
          @case ('completed') {
            <path d="M3 8.5l3.2 3.2L13 5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
          }
        }
      </svg>
      {{ label() }}
    </span>
  `,
})
export class StatusBadge {
  readonly status = input.required<Status>();
  protected label(): string {
    return statusLabel(this.status());
  }
}
