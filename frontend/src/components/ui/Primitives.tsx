import React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 disabled:pointer-events-none disabled:opacity-45 cursor-pointer",
  {
    variants: {
      variant: {
        primary:
          "bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-md hover:brightness-110 active:scale-[0.98]",
        gold:
          "bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 text-slate-950 font-bold shadow-md hover:brightness-110 active:scale-[0.98]",
        purple:
          "bg-gradient-to-r from-purple-600 to-violet-600 text-white shadow-md hover:brightness-110 active:scale-[0.98]",
        danger:
          "bg-gradient-to-r from-rose-600 to-red-600 text-white hover:brightness-110 active:scale-[0.98]",
        success:
          "bg-gradient-to-r from-emerald-500 to-teal-600 text-white hover:brightness-110 active:scale-[0.98]",
        outline:
          "border border-[var(--border-color)] bg-[var(--bg-surface-2)] text-[var(--text-primary)] hover:border-sky-500/60",
        ghost: "text-[var(--text-secondary)] hover:bg-sky-500/10 hover:text-[var(--text-primary)]",
      },
      size: {
        sm: "h-8 px-3 text-xs",
        md: "h-10 px-4 text-sm",
        lg: "h-12 px-6 text-base",
        xl: "h-14 px-8 text-lg",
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
    approved: "border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300",
    active: "border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300",
    live: "border-sky-500/50 bg-sky-500/20 text-sky-600 dark:text-cyan-300 animate-pulse",
    sold: "border-amber-500/50 bg-amber-500/20 text-amber-700 dark:text-amber-300",
    on_auction: "border-purple-500/50 bg-purple-500/20 text-purple-600 dark:text-purple-300",
    queued: "border-sky-500/40 bg-sky-500/15 text-sky-600 dark:text-sky-300",
    pending: "border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300",
    paused: "border-orange-500/40 bg-orange-500/15 text-orange-600 dark:text-orange-300",
    unsold: "border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-300",
    rejected: "border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-300",
    revoked: "border-rose-500/40 bg-rose-500/15 text-rose-600 dark:text-rose-300",
    idle: "border-slate-500/30 bg-slate-500/15 text-[var(--text-secondary)]",
    completed: "border-emerald-500/40 bg-emerald-500/15 text-emerald-600 dark:text-emerald-300",
  };
  const cls = map[status.toLowerCase()] || "border-slate-500/30 bg-slate-500/10 text-[var(--text-secondary)]";
  return (
    <span className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider", cls)}>
      {status.replace(/_/g, " ")}
    </span>
  );
}
