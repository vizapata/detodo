import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { UserRef } from '../core/models';

/** Renders a user. Deleted users: plain text + "(removed)". Blocked users keep the normal display. */
@Component({
  selector: 'app-user-name',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `{{ user().name }}@if (user().removed) {<span class="text-muted"> (removed)</span>}`,
})
export class UserName {
  readonly user = input.required<UserRef>();
}
