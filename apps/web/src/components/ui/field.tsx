import type { InputHTMLAttributes, ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string | undefined;
  hint?: ReactNode;
}

/** Labelled input with inline validation message. Pass react-hook-form's register() props through. */
export function Field({ label, error, hint, id, className, ...props }: FieldProps) {
  const inputId = id ?? props.name;
  const errorId = `${inputId}-error`;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-sm font-medium text-ink">
        {label}
      </label>
      <input
        id={inputId}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        className={cn(
          "h-10 rounded-md border border-line bg-surface px-3 text-sm text-ink placeholder:text-slate/70 focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/25",
          error && "border-debit focus:border-debit focus:ring-debit/25",
          className,
        )}
        {...props}
      />
      {error ? (
        <p id={errorId} className="text-sm text-debit">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-slate">{hint}</p>
      ) : null}
    </div>
  );
}
