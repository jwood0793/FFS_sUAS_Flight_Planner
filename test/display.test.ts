import { describe, expect, it } from 'vitest';
import { panelScale, toggleSun, setTheme, isDark, type Display } from '../src/ui/display';
import { sectionOpen } from '../src/ui/briefView';

const base: Display = { theme: 'auto', text: 'normal', lastTheme: 'auto' };

describe('display settings', () => {
  it('sunlight mode never shows text smaller than Large', () => {
    expect(panelScale(base)).toBe(1);
    expect(panelScale({ ...base, theme: 'sun' })).toBe(1.15);
    expect(panelScale({ ...base, theme: 'sun', text: 'larger' })).toBe(1.3);
  });
  it('the header button returns to the theme used before sunlight', () => {
    const dark = setTheme(base, 'dark');
    const sun = toggleSun(dark);
    expect(sun.theme).toBe('sun');
    expect(toggleSun(sun).theme).toBe('dark');
  });
  it('dark follows the device only on Match device', () => {
    expect(isDark(base, true)).toBe(true);
    expect(isDark({ ...base, theme: 'light' }, true)).toBe(false);
    expect(isDark({ ...base, theme: 'dark' }, false)).toBe(true);
    expect(isDark({ ...base, theme: 'sun' }, true)).toBe(false);
  });
});

describe('brief section folding', () => {
  it('keeps unfinished sections open', () => {
    expect(sectionOpen('a', 'todo', undefined, new Set())).toBe(true);
    expect(sectionOpen('a', 'stop', 'done', new Set())).toBe(true);
  });
  it('folds a section the moment it becomes done', () => {
    const open = new Set(['sec-a']);
    expect(sectionOpen('a', 'done', 'todo', open)).toBe(false);
    expect(open.has('sec-a')).toBe(false);
  });
  it('leaves an already-done section as the pilot set it', () => {
    expect(sectionOpen('a', 'done', 'done', new Set(['sec-a']))).toBe(true);
    expect(sectionOpen('a', 'done', undefined, new Set())).toBe(false);
  });
});
