import { AfterViewInit, ChangeDetectionStrategy, Component, ElementRef, inject, input, viewChild } from '@angular/core';
import { DialogRef } from './dialog.service';

let counter = 0;

/** Native <dialog> wrapper: focus trap, Esc to cancel, aria-labelledby. Close = DialogRef.close(undefined). */
@Component({
  selector: 'app-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <dialog #dlg class="max-h-[calc(100vh-32px)] w-[min(520px,calc(100vw-2rem))] rounded-lg border border-border bg-surface p-0 text-fg backdrop:bg-black/50" [attr.aria-labelledby]="titleId" (cancel)="onCancel($event)" (click)="onBackdrop($event)">
      <div class="flex flex-col">
        <header class="flex items-center justify-between border-b border-border px-4 py-3.5">
          <h2 [id]="titleId">{{ heading() }}</h2>
          <button type="button" class="rounded px-2 py-0.5 text-xl leading-none hover:bg-surface-2" aria-label="Close dialog" (click)="ref.close(undefined)">×</button>
        </header>
        <div class="overflow-y-auto p-4"><ng-content /></div>
        <footer class="flex justify-end gap-2 border-t border-border px-4 py-3"><ng-content select="[footer]" /></footer>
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
