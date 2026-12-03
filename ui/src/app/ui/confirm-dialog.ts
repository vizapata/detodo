import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ConfirmOptions, DIALOG_DATA, DialogRef } from './dialog.service';
import { ModalComponent } from './modal';

@Component({
  selector: 'app-confirm-dialog',
  imports: [ModalComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <app-modal [heading]="data.title">
      <p class="whitespace-pre-line wrap-anywhere">{{ data.message }}</p>
      <ng-container footer>
        <button type="button" class="btn" autofocus (click)="ref.close(false)">{{ data.cancelLabel ?? 'Cancel' }}</button>
        <button type="button" class="btn" [class.btn-danger]="data.danger" [class.btn-primary]="!data.danger" (click)="ref.close(true)">
          {{ data.confirmLabel ?? 'Confirm' }}
        </button>
      </ng-container>
    </app-modal>
  `,
})
export class ConfirmDialog {
  protected readonly data = inject(DIALOG_DATA) as ConfirmOptions;
  protected readonly ref = inject<DialogRef<boolean>>(DialogRef);
}
