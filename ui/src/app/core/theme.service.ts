import { Injectable, computed, effect, signal } from '@angular/core';

export type ThemeChoice = 'light' | 'dark';

const STORAGE_KEY = 'detodo.theme';

/**
 * Dark-mode switch. With no stored choice the system setting (prefers-color-scheme) applies;
 * toggling stores an explicit choice and sets `data-theme` on <html> (see styles.css).
 * index.html applies the stored choice before first paint to avoid a flash.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly media = window.matchMedia('(prefers-color-scheme: dark)');
  private readonly systemDark = signal(this.media.matches);
  private readonly choice = signal<ThemeChoice | null>(readStored());

  /** Whether the dark colour scheme is currently in effect. */
  readonly dark = computed(() => (this.choice() ?? (this.systemDark() ? 'dark' : 'light')) === 'dark');

  constructor() {
    this.media.addEventListener('change', (e) => this.systemDark.set(e.matches));
    effect(() => {
      const choice = this.choice();
      if (choice) document.documentElement.dataset['theme'] = choice;
      else delete document.documentElement.dataset['theme'];
    });
  }

  toggle(): void {
    const next: ThemeChoice = this.dark() ? 'light' : 'dark';
    this.choice.set(next);
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      /* storage unavailable: the choice only lasts for this session */
    }
  }
}

function readStored(): ThemeChoice | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === 'light' || value === 'dark' ? value : null;
  } catch {
    return null;
  }
}
