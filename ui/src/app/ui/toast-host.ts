import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ToastKind, ToastService } from './toast.service';

const TOAST =
  'pointer-events-auto flex max-w-[460px] items-center gap-2 rounded-md border border-l-[5px] border-border bg-surface py-2 pr-2 pl-3 shadow-[0_6px_18px_rgb(0_0_0/0.2)]';

@Component({
  selector: 'app-toast-host',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="pointer-events-none fixed inset-x-4 bottom-4 z-200 flex flex-col items-end gap-2" aria-live="polite" aria-atomic="false">
      @for (t of toasts.toasts(); track t.id) {
        <div [class]="toastClass[t.kind]" [attr.role]="t.kind === 'error' ? 'alert' : 'status'">
          <span>{{ t.message }}</span>
          <button type="button" class="rounded px-2 py-0.5 text-xl leading-none hover:bg-surface-2" aria-label="Dismiss message" (click)="toasts.dismiss(t.id)">×</button>
        </div>
      }
    </div>
  `,
})
export class ToastHost {
  protected readonly toastClass: Record<ToastKind, string> = {
    info: `${TOAST} border-l-primary`,
    success: `${TOAST} border-l-st-completed-fg`,
    error: `${TOAST} border-l-danger`,
  };
  protected readonly toasts = inject(ToastService);
}
