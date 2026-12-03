import { Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { ApiService } from './api.service';
import { Me } from './models';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly router = inject(Router);

  readonly me = signal<Me | null>(null);
  readonly isAdmin = computed(() => this.me()?.isAdmin === true);

  /** Called once at startup. A 401 simply means "not logged in". */
  async load(): Promise<void> {
    try {
      this.me.set(await this.api.me());
    } catch {
      this.me.set(null);
    }
  }

  /** Re-reads the profile (e.g. after memberships changed). Keeps current value on failure. */
  async refresh(): Promise<void> {
    try {
      this.me.set(await this.api.me());
    } catch {
      /* 401 is handled by the interceptor */
    }
  }

  async login(login: string, password: string): Promise<void> {
    this.me.set(await this.api.login(login, password));
  }

  async logout(): Promise<void> {
    try {
      await this.api.logout();
    } finally {
      this.me.set(null);
      await this.router.navigate(['/login']);
    }
  }

  /** The session is gone (401 from any call): clear state and go to the login page. */
  handleUnauthorized(): void {
    if (this.me() === null) return;
    this.me.set(null);
    void this.router.navigate(['/login']);
  }

  setLastScope(scopeId: string): void {
    const me = this.me();
    if (me) this.me.set({ ...me, lastScopeId: scopeId });
  }
}
