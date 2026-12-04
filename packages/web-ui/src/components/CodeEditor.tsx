import Editor, { useMonaco, type Monaco } from '@monaco-editor/react';
import { useEffect } from 'react';
import { useAppStore } from '../store/useAppStore';
import { isDarkTheme } from '../lib/themes';

interface CodeEditorProps {
  value: string;
  language?: string;
  onChange?: (value: string) => void;
  readOnly?: boolean;
}

/** '#0A1628' stays as-is; an accent triplet like '30 107 78' becomes '#1e6b4e'. */
function cssColor(name: string): string {
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (raw.startsWith('#')) return raw;
  const rgb = raw.split(/\s+/).map(Number);
  if (rgb.length !== 3 || rgb.some(Number.isNaN)) return '#888888';
  return '#' + rgb.map(n => n.toString(16).padStart(2, '0')).join('');
}

/**
 * A Monaco theme built from the app theme's live CSS variables, so every app theme restyles
 * the editor without a hand-written editor palette. Named per app theme, so switching themes
 * is just setTheme on an already-defined name. The <html> data-theme attribute must already
 * point at `themeId` (the store's setTheme sets it before React re-renders).
 */
function defineEditorTheme(monaco: Monaco, themeId: string): string {
  const name = `monastery-${themeId}`;
  const dark = isDarkTheme(themeId);
  const hex = (n: string) => cssColor(n).slice(1);
  const pine = cssColor('--accent-pine');
  monaco.editor.defineTheme(name, {
    base: dark ? 'vs-dark' : 'vs',
    inherit: true,
    rules: [
      { token: 'comment', foreground: hex('--text-muted'), fontStyle: 'italic' },
      { token: 'string', foreground: hex('--accent-lantern') },
      { token: 'keyword', foreground: pine.slice(1), fontStyle: 'bold' },
      { token: 'function', foreground: dark ? '5DADE2' : '1F6FB2' },
      { token: 'variable', foreground: hex('--text-primary') },
      { token: 'type', foreground: dark ? 'D4C3A3' : '8A6A3A', fontStyle: 'italic' },
    ],
    colors: {
      'editor.background': cssColor('--bg-primary'),
      'editor.foreground': cssColor('--text-primary'),
      'editor.lineHighlightBackground': cssColor('--bg-tertiary'),
      'editorLineNumber.foreground': cssColor('--text-muted'),
      'editorCursor.foreground': cssColor('--accent-lantern'),
      'editor.selectionBackground': `${pine}55`,
      'editor.inactiveSelectionBackground': `${pine}28`,
      'scrollbarSlider.background': `${cssColor('--text-muted')}44`,
      'scrollbarSlider.hoverBackground': `${cssColor('--text-muted')}88`,
    },
  });
  return name;
}

export function CodeEditor({
  value,
  language = 'typescript',
  onChange,
  readOnly = false
}: CodeEditorProps) {
  const theme = useAppStore(s => s.theme);
  const monaco = useMonaco();

  // Follow theme changes while the editor is open.
  useEffect(() => {
    if (monaco) monaco.editor.setTheme(defineEditorTheme(monaco, theme));
  }, [monaco, theme]);

  return (
    <div className="h-full w-full">
      <Editor
        height="100%"
        language={language}
        value={value}
        onChange={(newValue) => onChange?.(newValue || '')}
        beforeMount={(m) => { defineEditorTheme(m, theme); }}
        options={{
          readOnly,
          minimap: { enabled: true },
          fontSize: 14,
          lineNumbers: 'on',
          renderWhitespace: 'selection',
          wordWrap: 'on',
          automaticLayout: true,
          scrollBeyondLastLine: false,
          smoothScrolling: true,
          cursorBlinking: 'smooth',
          cursorSmoothCaretAnimation: 'on',
        }}
        theme={`monastery-${theme}`}
      />
    </div>
  );
}
