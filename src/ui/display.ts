/**
 * Display settings for field use: colour theme (follow the device, light,
 * dark, or a high-contrast "sunlight" mode) and text size. Saved on the
 * device and applied as attributes on <html> so the CSS can switch.
 */
export type Theme = 'auto' | 'light' | 'dark' | 'sun';
export type TextSize = 'normal' | 'large' | 'larger';
export interface Display {
  theme: Theme;
  text: TextSize;
  /** Theme to go back to when sunlight mode is switched off from the header. */
  lastTheme: Exclude<Theme, 'sun'>;
}

export const THEME_LABEL: Record<Theme, string> = { auto: 'Match device', light: 'Light', dark: 'Dark', sun: 'Sunlight' };
export const TEXT_LABEL: Record<TextSize, string> = { normal: 'Normal', large: 'Large', larger: 'Larger' };
/** Panel scale for each text size. Sunlight mode is never smaller than Large. */
const SCALE: Record<TextSize, number> = { normal: 1, large: 1.15, larger: 1.3 };

const KEY = 'ffs-display';
const DEFAULT: Display = { theme: 'auto', text: 'normal', lastTheme: 'auto' };

export function loadDisplay(): Display {
  try {
    const d = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Display>;
    return {
      theme: d.theme && d.theme in THEME_LABEL ? d.theme : DEFAULT.theme,
      text: d.text && d.text in TEXT_LABEL ? d.text : DEFAULT.text,
      lastTheme: d.lastTheme && d.lastTheme in THEME_LABEL && d.lastTheme !== ('sun' as Theme) ? d.lastTheme : DEFAULT.lastTheme,
    };
  } catch {
    return { ...DEFAULT };
  }
}

export function saveDisplay(d: Display) {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    /* storage unavailable */
  }
}

/** The panel scale for a setting: sunlight mode bumps Normal text to Large. */
export function panelScale(d: Display): number {
  return d.theme === 'sun' && d.text === 'normal' ? SCALE.large : SCALE[d.text];
}

/** Whether the page is showing dark colours right now. */
export function isDark(d: Display, prefersDark: boolean): boolean {
  return d.theme === 'dark' || (d.theme === 'auto' && prefersDark);
}

export function applyDisplay(d: Display, root: HTMLElement = document.documentElement) {
  root.dataset.theme = d.theme;
  root.style.setProperty('--ui-scale', String(panelScale(d)));
  const prefersDark = typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
  const meta = document.querySelector('meta[name="theme-color"]');
  meta?.setAttribute('content', d.theme === 'sun' ? '#000000' : isDark(d, prefersDark) ? '#0f1411' : '#1f3d2b');
}

/** Header button: switch sunlight mode on, or back to the theme used before. */
export function toggleSun(d: Display): Display {
  if (d.theme === 'sun') return { ...d, theme: d.lastTheme };
  return { ...d, theme: 'sun', lastTheme: d.theme };
}

/** Picking a theme from the Tools tab. */
export function setTheme(d: Display, theme: Theme): Display {
  return { ...d, theme, lastTheme: theme === 'sun' ? d.lastTheme : theme };
}
