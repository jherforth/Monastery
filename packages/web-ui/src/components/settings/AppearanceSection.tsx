import { Check } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import { THEMES, type ThemeDef } from '../../lib/themes';

/** A miniature of the workbench drawn in the theme's own colours. */
function ThemePreview({ t }: { t: ThemeDef }) {
  const [page, panel, accent, highlight, text] = t.swatches;
  return (
    <div className="h-24 rounded-lg p-2 flex gap-1.5" style={{ background: page }} aria-hidden>
      <div className="w-1/4 rounded-md p-1.5 space-y-1" style={{ background: panel }}>
        {[70, 50, 60].map((w, i) => (
          <div key={i} className="h-1 rounded-full" style={{ width: `${w}%`, background: text, opacity: 0.35 }} />
        ))}
      </div>
      <div className="flex-1 rounded-md p-2 flex flex-col gap-1.5" style={{ background: panel }}>
        <div className="h-1.5 w-3/4 rounded-full" style={{ background: text, opacity: 0.7 }} />
        <div className="h-1.5 w-1/2 rounded-full" style={{ background: text, opacity: 0.35 }} />
        <div className="mt-auto flex items-center gap-1.5">
          <div className="h-3.5 w-10 rounded" style={{ background: accent }} />
          <div className="h-2 w-2 rounded-full" style={{ background: highlight }} />
        </div>
      </div>
    </div>
  );
}

export function AppearanceSection() {
  const theme = useAppStore(s => s.theme);
  const setTheme = useAppStore(s => s.setTheme);

  const group = (mode: 'dark' | 'light', title: string) => (
    <section>
      <h3 className="text-xs font-medium text-monastery-text-secondary uppercase tracking-wider mb-3">{title}</h3>
      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        {THEMES.filter(t => t.mode === mode).map(t => {
          const active = t.id === theme;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTheme(t.id)}
              aria-pressed={active}
              className={`text-left p-2 rounded-xl border transition-colors ${
                active
                  ? 'border-monastery-lantern bg-monastery-lantern/10'
                  : 'border-monastery-dark-border hover:border-monastery-text-muted bg-monastery-dark-bg'
              }`}
            >
              <ThemePreview t={t} />
              <div className="flex items-center gap-1.5 mt-2 px-1">
                <span className="text-sm font-medium text-monastery-text-primary flex-1">{t.label}</span>
                {active && <Check size={14} className="text-monastery-lantern" />}
              </div>
              <p className="text-[11px] text-monastery-text-muted px-1 leading-snug">{t.blurb}</p>
            </button>
          );
        })}
      </div>
    </section>
  );

  return (
    <div className="space-y-7">
      {group('dark', 'Dark themes')}
      {group('light', 'Light themes')}
      <p className="text-xs text-monastery-text-muted">
        The sun/moon button in the top bar switches between your last dark and last light theme.
        Your choice is saved in this browser.
      </p>
    </div>
  );
}
