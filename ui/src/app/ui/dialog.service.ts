import {
  ApplicationRef,
  EnvironmentInjector,
  Injectable,
  InjectionToken,
  Injector,
  Type,
  createComponent,
  inject,
} from '@angular/core';

export const DIALOG_DATA = new InjectionToken<unknown>('DIALOG_DATA');

export class DialogRef<R = unknown> {
  private resolver!: (value: R | undefined) => void;
  readonly closed = new Promise<R | undefined>((resolve) => (this.resolver = resolve));
  private done = false;

  close(result?: R): void {
    if (this.done) return;
    this.done = true;
    this.resolver(result);
  }
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

/** Opens components inside a native <dialog> (see ModalComponent). */
@Injectable({ providedIn: 'root' })
export class DialogService {
  private readonly appRef = inject(ApplicationRef);
  private readonly env = inject(EnvironmentInjector);

  async open<R = unknown, D = unknown>(component: Type<unknown>, data?: D): Promise<R | undefined> {
    const ref = new DialogRef<R>();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const injector = Injector.create({
      parent: this.env,
      providers: [
        { provide: DialogRef, useValue: ref },
        { provide: DIALOG_DATA, useValue: data },
      ],
    });
    const cmp = createComponent(component, { environmentInjector: this.env, elementInjector: injector, hostElement: host });
    this.appRef.attachView(cmp.hostView);
    const previouslyFocused = document.activeElement as HTMLElement | null;
    try {
      return await ref.closed;
    } finally {
      this.appRef.detachView(cmp.hostView);
      cmp.destroy();
      host.remove();
      previouslyFocused?.focus?.();
    }
  }

  async confirm(options: ConfirmOptions): Promise<boolean> {
    const { ConfirmDialog } = await import('./confirm-dialog');
    return (await this.open<boolean, ConfirmOptions>(ConfirmDialog, options)) === true;
  }
}
