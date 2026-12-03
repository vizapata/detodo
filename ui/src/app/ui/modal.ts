import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, inject, input, viewChild } from '@angular/core';
import { DialogRef } from './dialog.service';

let counter = 0;

/** Native <dialog> wrapper: focus trap, Esc to cancel, aria-labelledby. Close = DialogRef.close(undefined). */
@Component({
  selector: 'app-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dlg class="modal" [attr.aria-labelledby]="titleId" (cancel)="onCancel($event)" (click)="onBackdrop($event)">
      <div class="modal-body">
        <header class="modal-head">
          <h2 [id]="titleId">{{ heading() }}</h2>
          <button type="button" class="icon-btn" aria-label="Close dialog" (click)="ref.close(undefined)">×</button>
        </header>
        <div class="modal-content"><ng-content /></div>
        <footer class="modal-foot"><ng-content select="[footer]" /></footer>
      </div>
    </dialog>
  `,
})
export class ModalComponent implements AfterViewInit {
  readonly heading = input.required<string>();
  protected readonly ref = inject(DialogRef);
  protected readonly titleId = `modal-title-${++counter}`;
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');

  ngAfterViewInit(): void {
    this.dlg().nativeElement.showModal();
  }

  protected onCancel(event: Event): void {
    event.preventDefault();
    this.ref.close(undefined);
  }

  protected onBackdrop(event: MouseEvent): void {
    if (event.target === this.dlg().nativeElement) this.ref.close(undefined);
  }
}
