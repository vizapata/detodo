import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { PAGE_SIZES } from '../core/models';

let counter = 0;

@Component({
  selector: 'app-pager',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <nav class="mt-3 flex flex-wrap items-center justify-end gap-2.5 text-[0.875rem] max-sm:justify-start" aria-label="Pagination">
      <label class="mr-auto inline-flex items-center gap-1.5" [attr.for]="id">
        Per page
        <select class="px-1.5 py-[3px]" [id]="id" [value]="pageSize()" (change)="onSize($event)">
          @for (s of sizes; track s) {
            <option [value]="s" [selected]="s === pageSize()">{{ s }}</option>
          }
        </select>
      </label>
      <span class="" aria-live="polite">{{ rangeText() }}</span>
      <button type="button" class="btn btn-sm" [disabled]="page() <= 1" (click)="pageChange.emit(page() - 1)">Previous</button>
      <span class="">Page {{ page() }} / {{ pages() }}</span>
      <button type="button" class="btn btn-sm" [disabled]="page() >= pages()" (click)="pageChange.emit(page() + 1)">Next</button>
    </nav>
  `,
})
export class Pager {
  readonly page = input.required<number>();
  readonly pageSize = input.required<number>();
  readonly total = input.required<number>();
  readonly pageChange = output<number>();
  readonly pageSizeChange = output<number>();

  protected readonly id = `pager-size-${++counter}`;
  protected readonly sizes = PAGE_SIZES;
  protected readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.pageSize())));
  protected readonly rangeText = computed(() => {
    const total = this.total();
    if (total === 0) return '0 results';
    const from = (this.page() - 1) * this.pageSize() + 1;
    const to = Math.min(total, this.page() * this.pageSize());
    return `${from}–${to} of ${total}`;
  });

  protected onSize(event: Event): void {
    this.pageSizeChange.emit(Number((event.target as HTMLSelectElement).value));
  }
}
