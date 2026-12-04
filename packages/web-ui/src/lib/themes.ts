/**
 * Colour themes. Each id has a `[data-theme="…"]` block in index.css that sets every colour
 * variable (backgrounds, text, borders, the three accents, the page gradient); Tailwind's
 * monastery-* colours read those variables, so components never branch on the theme. The
 * only code that cares is what needs a dark/light answer: the logo and the code editor's base.
 * Adding a theme = one entry here + one CSS block.
 */
export type ThemeMode = 'dark' | 'light';

export interface ThemeDef {
  id: string;
  label: string;
  mode: ThemeMode;
  blurb: string;
  /** For the Settings preview card: [page, panel, accent, highlight, text]. */
  swatches: [string, string, string, string, string];
}

export const THEMES = [
  { id: 'monastery-dark', label: 'Night Office', mode: 'dark', blurb: 'Deep navy with pine and lantern — the original.',
    swatches: ['#0A1628', '#0F1D32', '#1E6B4E', '#F4A460', '#E6EDF3'] },
  { id: 'vespers', label: 'Vespers', mode: 'dark', blurb: 'Warm plum dusk, wine accents, candle gold.',
    swatches: ['#1A1218', '#221820', '#8E3B53', '#E8B45A', '#F2E6E0'] },
  { id: 'cloister', label: 'Cloister', mode: 'dark', blurb: 'Neutral graphite with sage and warm stone.',
    swatches: ['#141619', '#1B1E22', '#5E8C6A', '#D9B38C', '#E4E7EA'] },
  { id: 'abbey-garden', label: 'Abbey Garden', mode: 'dark', blurb: 'Deep forest green, moss and honey.',
    swatches: ['#0D1A14', '#12231B', '#4E8A3E', '#E9B949', '#E3EEE6'] },
  { id: 'scriptorium-light', label: 'Scriptorium', mode: 'light', blurb: 'Clean daylight blues.',
    swatches: ['#F0F4FA', '#FFFFFF', '#1E6B4E', '#F4A460', '#0A1628'] },
  { id: 'vellum', label: 'Vellum', mode: 'light', blurb: 'Warm parchment, oxblood ink, ochre.',
    swatches: ['#F6F0E4', '#FFFBF3', '#8B2E2E', '#C07F1F', '#2B1D14'] },
] as const satisfies readonly ThemeDef[];

export type ThemeId = (typeof THEMES)[number]['id'];

export const DEFAULT_THEME: Record<ThemeMode, ThemeId> = { dark: 'monastery-dark', light: 'scriptorium-light' };

export const isThemeId = (id: unknown): id is ThemeId => THEMES.some(t => t.id === id);

export const themeById = (id: string): ThemeDef => THEMES.find(t => t.id === id) ?? THEMES[0];

export const isDarkTheme = (id: string) => themeById(id).mode === 'dark';

/** Put the theme on <html>, where index.css picks it up. */
export const applyThemeAttr = (id: string) => document.documentElement.setAttribute('data-theme', id);
