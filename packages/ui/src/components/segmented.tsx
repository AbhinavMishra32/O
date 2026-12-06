import { cn } from "../lib/utils";
import { focusHalo } from "./control";

/**
 * A choice between a few views: no track, just a grey pill behind the one you're
 * on, which slides between equal-width segments. Equal widths are what let the thumb
 * be pure CSS — no measuring, so it lands correctly on the first paint.
 */
export function Segmented<T extends string>({
  ariaLabel,
  className,
  disabled = false,
  onChange,
  options,
  value,
}: {
  ariaLabel: string;
  className?: string;
  disabled?: boolean;
  onChange(value: NoInfer<T>): void;
  options: Array<{ value: NoInfer<T>; label: string; icon?: React.ComponentType<{ className?: string }>; disabled?: boolean; title?: string }>;
  value: T;
}) {
  const index = Math.max(0, options.findIndex((option) => option.value === value));

  return (
    <div
      aria-label={ariaLabel}
      className={cn(
        "relative grid shrink-0 rounded-md",
        disabled && "pointer-events-none opacity-50",
        className,
      )}
      role="radiogroup"
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0 rounded-md bg-[var(--sidebar-accent-active)] transition-[left] duration-[var(--motion-state,150ms)] ease-[var(--ease-surface,ease)] motion-reduce:transition-none"
        style={{
          left: `calc(${index} * 100% / ${options.length})`,
          width: `calc(100% / ${options.length})`,
        }}
      />
      {options.map(({ value: option, label, icon: Icon, disabled: off, title }) => (
        <button
          aria-checked={option === value}
          className={cn(
            "relative z-10 inline-flex h-7 max-md:h-9 items-center justify-center gap-1.5 rounded-md px-3 text-xs font-medium transition-colors",
            focusHalo,
            option === value ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            off && "cursor-not-allowed opacity-40 hover:text-muted-foreground",
          )}
          disabled={off}
          key={option}
          onClick={() => option !== value && !off && onChange(option)}
          role="radio"
          title={title}
          type="button"
        >
          {Icon && <Icon className="size-3.5" />}
          {label}
        </button>
      ))}
    </div>
  );
}
