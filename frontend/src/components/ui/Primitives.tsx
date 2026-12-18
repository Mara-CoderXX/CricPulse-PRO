import React, { useEffect, useRef, useState } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { MoreVertical } from "lucide-react";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:pointer-events-none disabled:opacity-45 cursor-pointer",
  {
    variants: {
      variant: {
        primary: "bg-sky-600 text-white hover:bg-sky-700",
        gold: "bg-amber-500 text-slate-950 font-semibold hover:bg-amber-400",
        purple: "bg-indigo-600 text-white hover:bg-indigo-700",
        danger: "bg-rose-600 text-white hover:bg-rose-700",
        success: "bg-emerald-600 text-white hover:bg-emerald-700",
        outline:
          "border border-[var(--border-color)] bg-[var(--bg-surface-2)] text-[var(--text-primary)] hover:border-sky-500/60",
        ghost: "text-[var(--text-secondary)] hover:bg-sky-500/10 hover:text-[var(--text-primary)]",
      },
      size: {
        sm: "min-h-8 px-3 py-1.5 text-xs",
        md: "min-h-10 px-4 py-2 text-sm",
        lg: "min-h-11 px-5 py-2.5 text-base",
        xl: "min-h-12 px-6 py-3 text-base font-semibold",
      },
    },
    defaultVariants: {
      variant: "primary",
      size: "md",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  )
);
Button.displayName = "Button";

export function Card({
  className,
  glow = false,
  children,
}: {
  className?: string;
  glow?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn(glow ? "broadcast-card-glow" : "broadcast-card", "rounded-xl", className)}>
      {children}
    </div>
  );
}

export function Input({ className, ...props }: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className={cn(
        "theme-input h-10 w-full rounded-lg border px-3 text-sm placeholder:text-[var(--text-muted)] focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500",
        className
      )}
      {...props}
    />
  );
}

export function Select({ className, children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select
      className={cn(
        "theme-input h-10 w-full rounded-lg border px-3 text-sm focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500",
        className
      )}
      {...props}
    >
      {children}
    </select>
  );
}

export function Textarea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className={cn(
        "theme-input w-full rounded-lg border p-3 text-sm placeholder:text-[var(--text-muted)] focus:border-sky-500 focus:outline-none focus:ring-1 focus:ring-sky-500",
        className
      )}
      {...props}
    />
  );
}

export function StatusPill({ status }: { status: string }) {
  const map: Record<string, string> = {
    approved: "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
    active: "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
    live: "border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300",
    sold: "border-amber-500/40 bg-amber-500/15 text-amber-800 dark:text-amber-300",
    on_auction: "border-indigo-500/40 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300",
    queued: "border-sky-500/35 bg-sky-500/12 text-sky-700 dark:text-sky-300",
    pending: "border-amber-500/35 bg-amber-500/12 text-amber-800 dark:text-amber-300",
    paused: "border-orange-500/35 bg-orange-500/12 text-orange-700 dark:text-orange-300",
    unsold: "border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-300",
    rejected: "border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-300",
    revoked: "border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-300",
    idle: "border-slate-500/25 bg-slate-500/10 text-[var(--text-secondary)]",
    completed: "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
  };
  const cls = map[status.toLowerCase()] || "border-slate-500/25 bg-slate-500/10 text-[var(--text-secondary)]";
  const label = status.replace(/_/g, " ");
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize", cls)}>
      {label}
    </span>
  );
}

export function Badge({
  variant = "default",
  className,
  children,
}: {
  variant?: "default" | "sold" | "unsold" | "live";
  className?: string;
  children: React.ReactNode;
}) {
  const styles: Record<string, string> = {
    sold: "border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300",
    unsold: "border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-300",
    live: "border-sky-500/40 bg-sky-500/15 text-sky-700 dark:text-sky-300",
    default: "border-slate-500/25 bg-slate-500/10 text-[var(--text-secondary)]",
  };
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium", styles[variant] || styles.default, className)}>
      {children}
    </span>
  );
}

export interface ActionMenuItem {
  label: string;
  onClick: () => void;
  danger?: boolean;
  disabled?: boolean;
}

export function ActionMenu({
  items,
  label = "More actions",
}: {
  items: ActionMenuItem[];
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  return (
    <div ref={ref} className="relative inline-block text-left">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        aria-label={label}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        className="h-8 w-8 p-0"
      >
        <MoreVertical className="h-4 w-4" />
      </Button>
      {open && (
        <div className="broadcast-card absolute right-0 mt-1 w-48 rounded-lg py-1 shadow-2xl z-50 border border-[var(--border-color)]">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              disabled={item.disabled}
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                item.onClick();
              }}
              className={cn(
                "w-full text-left px-3 py-2 text-xs font-medium transition-colors disabled:opacity-45",
                item.danger
                  ? "text-rose-500 hover:bg-rose-500/10"
                  : "text-theme-primary hover:bg-sky-500/10"
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  variant = "danger",
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  variant?: "danger" | "gold" | "primary";
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
      <Card glow className="w-full max-w-md p-6 space-y-4">
        <h3 className="font-display text-lg font-bold uppercase text-theme-primary">{title}</h3>
        <p className="text-xs text-theme-secondary leading-relaxed">{description}</p>
        <div className="flex items-center justify-end gap-2 pt-2">
          <Button type="button" size="sm" variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="button" size="sm" variant={variant} onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      </Card>
    </div>
  );
}
