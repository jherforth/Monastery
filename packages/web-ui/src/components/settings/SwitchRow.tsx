import { ReactNode } from 'react';

interface SwitchRowProps {
  label: string;
  description: ReactNode;
  checked: boolean;
  onChange: (on: boolean) => void;
  icon?: ReactNode;
}

/** One setting as a row: label and description on the left, a switch on the right. */
export function SwitchRow({ label, description, checked, onChange, icon }: SwitchRowProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="w-full flex items-center gap-3 px-4 py-3 text-left rounded-xl bg-monastery-dark-bg hover:bg-monastery-dark-tertiary transition-colors"
    >
      {icon && <span className="shrink-0 text-monastery-lantern">{icon}</span>}
      <span className="flex-1 min-w-0">
        <span className="block text-sm text-monastery-text-primary">{label}</span>
        <span className="block text-xs text-monastery-text-muted mt-0.5">{description}</span>
      </span>
      <span
        aria-hidden
        className={`relative w-9 h-5 rounded-full shrink-0 transition-colors ${checked ? 'bg-monastery-pine' : 'bg-monastery-dark-tertiary border border-monastery-dark-border'}`}
      >
        <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`} />
      </span>
    </button>
  );
}
