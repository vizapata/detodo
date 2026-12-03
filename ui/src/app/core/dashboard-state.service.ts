import { Injectable, computed, inject, signal } from '@angular/core';
import { AuthService } from './auth.service';
import { DashboardTab, ProjectSortKey, SortDir, Status } from './models';

/**
 * Dashboard view state. Lives in a root service so it survives navigating to a project and back.
 *
 * Rules (product definition, section 2):
 *  - any change to filter/sort/page size/tab/scope resets the page to 1;
 *  - text filter, sort and page size persist across tabs;
 *  - switching scope clears the filters but keeps sort and page size;
 *  - only the last-used scope persists across sessions (server side, via /me/last-scope).
 */
@Injectable({ providedIn: 'root' })
export class DashboardState {
  private readonly auth = inject(AuthService);

  readonly scopeId = signal<string | null>(null);
  readonly tab = signal<DashboardTab>('pending');
  readonly q = signal('');
  readonly status = signal<Status | ''>('');
  readonly assignedToMe = signal(false);
  readonly sort = signal<ProjectSortKey>('created');
  readonly dir = signal<SortDir>('desc');
  readonly pageSize = signal(10);
  readonly page = signal(1);

  /** Status is only meaningful (and visible) on the Pending tab. */
  readonly hasFilters = computed(
    () =>
      this.q().trim() !== '' ||
      this.assignedToMe() ||
      (this.tab() === 'pending' && this.status() !== ''),
  );

  /** Picks the initial scope: a still-valid scope in state, else last-used, else first alphabetically. */
  ensureScope(): string | null {
    const me = this.auth.me();
    if (!me || me.scopes.length === 0) {
      this.scopeId.set(null);
      return null;
    }
    const current = this.scopeId();
    if (current && me.scopes.some((s) => s.slug === current)) return current;
    const preferred =
      me.lastScopeId && me.scopes.some((s) => s.slug === me.lastScopeId)
        ? me.lastScopeId
        : me.scopes[0].slug; // server returns scopes sorted by name
    this.scopeId.set(preferred);
    this.page.set(1);
    return preferred;
  }

  setScope(slug: string): void {
    this.scopeId.set(slug);
    this.clearFilters();
  }

  setTab(tab: DashboardTab): void {
    this.tab.set(tab);
    this.page.set(1);
  }

  setQuery(q: string): void {
    this.q.set(q);
    this.page.set(1);
  }

  setStatus(status: Status | ''): void {
    this.status.set(status);
    this.page.set(1);
  }

  setAssignedToMe(value: boolean): void {
    this.assignedToMe.set(value);
    this.page.set(1);
  }

  setSort(sort: ProjectSortKey, dir: SortDir): void {
    this.sort.set(sort);
    this.dir.set(dir);
    this.page.set(1);
  }

  setPageSize(size: number): void {
    this.pageSize.set(size);
    this.page.set(1);
  }

  clearFilters(): void {
    this.q.set('');
    this.status.set('');
    this.assignedToMe.set(false);
    this.page.set(1);
  }

  reset(): void {
    this.scopeId.set(null);
    this.tab.set('pending');
    this.sort.set('created');
    this.dir.set('desc');
    this.pageSize.set(10);
    this.clearFilters();
  }
}
