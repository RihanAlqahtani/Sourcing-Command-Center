/**
 * 3Lines Design System primitives.
 * Mirrors ui_kits/command-center/Primitives.jsx so components across the app
 * share exact classes for Button, Card, Badge, Input, and the signature
 * ModuleIcon (10%-opacity tinted tile with a lucide icon).
 */
import * as React from "react";
import type { LucideIcon } from "lucide-react";

type ButtonVariant = "primary" | "outline" | "secondary" | "ghost" | "destructive" | "link";
type ButtonSize = "sm" | "md" | "lg" | "icon";

const BTN_BASE =
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none";
const BTN_SIZE: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-xs",
  md: "h-9 px-4 text-sm",
  lg: "h-10 px-6 text-sm",
  icon: "h-9 w-9",
};
const BTN_VARIANT: Record<ButtonVariant, string> = {
  primary: "bg-[var(--primary)] text-white shadow-xs hover:bg-[oklch(0.549_0.113_243.962/0.9)]",
  outline:
    "border border-[var(--border)] bg-white text-[var(--foreground)] shadow-xs hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)]",
  secondary: "bg-[var(--secondary)] text-[var(--secondary-foreground)] hover:bg-[oklch(0.97_0_0/0.8)]",
  ghost: "text-[var(--foreground)] hover:bg-[var(--accent)] hover:text-[var(--accent-foreground)]",
  destructive:
    "bg-[var(--destructive)] text-white shadow-xs hover:bg-[oklch(0.577_0.245_27.325/0.9)]",
  link: "text-[var(--primary)] underline-offset-4 hover:underline p-0 h-auto bg-transparent",
};

export const Button = React.forwardRef<
  HTMLButtonElement,
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; size?: ButtonSize }
>(function Button({ variant = "primary", size = "md", className = "", ...rest }, ref) {
  return (
    <button
      ref={ref}
      className={`${BTN_BASE} ${BTN_SIZE[size]} ${BTN_VARIANT[variant]} ${className}`}
      {...rest}
    />
  );
});

export function Card({ className = "", ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={`rounded-xl border border-[var(--border)] bg-white text-[var(--card-foreground)] shadow-sm ${className}`}
      {...rest}
    />
  );
}
export function CardHeader({ className = "", ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={`flex flex-col gap-1.5 px-5 pt-5 ${className}`} {...rest} />;
}
export function CardTitle({ className = "", ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={`text-sm font-semibold leading-none ${className}`} {...rest} />;
}
export function CardDescription({ className = "", ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={`text-xs text-[var(--muted-foreground)] ${className}`} {...rest} />;
}
export function CardContent({ className = "", ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={`p-5 ${className}`} {...rest} />;
}
export function CardFooter({ className = "", ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={`flex items-center px-5 pb-5 ${className}`} {...rest} />;
}

type BadgeVariant =
  | "default"
  | "secondary"
  | "outline"
  | "destructive"
  | "success"
  | "warning"
  | "danger"
  | "info";

const BADGE: Record<BadgeVariant, string> = {
  default: "bg-[var(--primary)] text-white border-transparent",
  secondary: "bg-[var(--secondary)] text-[var(--secondary-foreground)] border-transparent",
  outline: "text-[var(--foreground)] border border-[var(--border)] bg-transparent",
  destructive: "bg-[var(--destructive)] text-white border-transparent",
  success:
    "bg-[oklch(0.696_0.17_162.48/0.15)] text-[oklch(0.5_0.17_162.48)] border border-[oklch(0.696_0.17_162.48/0.25)]",
  warning:
    "bg-[oklch(0.769_0.188_70.08/0.2)] text-[oklch(0.55_0.188_70.08)] border border-[oklch(0.769_0.188_70.08/0.3)]",
  danger:
    "bg-[oklch(0.637_0.237_25.331/0.15)] text-[oklch(0.55_0.237_25.331)] border border-[oklch(0.637_0.237_25.331/0.25)]",
  info:
    "bg-[oklch(0.623_0.188_259.81/0.12)] text-[oklch(0.45_0.188_259.81)] border border-[oklch(0.623_0.188_259.81/0.25)]",
};

export function Badge({
  variant = "default",
  className = "",
  children,
}: {
  variant?: BadgeVariant;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-medium leading-5 ${BADGE[variant]} ${className}`}
    >
      {children}
    </span>
  );
}

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  function Input({ className = "", ...rest }, ref) {
    return (
      <input
        ref={ref}
        className={`h-9 w-full rounded-md border border-[var(--input)] bg-transparent px-3 text-sm shadow-xs outline-none placeholder:text-[var(--muted-foreground)] transition-[box-shadow,border-color] focus-visible:border-[var(--primary)] ${className}`}
        {...rest}
      />
    );
  },
);

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(function Textarea({ className = "", ...rest }, ref) {
  return (
    <textarea
      ref={ref}
      className={`w-full rounded-md border border-[var(--input)] bg-transparent px-3 py-2 text-sm shadow-xs outline-none placeholder:text-[var(--muted-foreground)] transition-[box-shadow,border-color] focus-visible:border-[var(--primary)] ${className}`}
      {...rest}
    />
  );
});

type ModuleColor = "blue" | "emerald" | "purple" | "orange" | "red" | "teal" | "amber" | "primary";
const MODULE_COLOR: Record<ModuleColor, string> = {
  blue: "oklch(0.623 0.188 259.81)",
  emerald: "oklch(0.696 0.17 162.48)",
  purple: "oklch(0.627 0.265 303.9)",
  orange: "oklch(0.705 0.213 47.604)",
  red: "oklch(0.637 0.237 25.331)",
  teal: "oklch(0.704 0.14 182.503)",
  amber: "oklch(0.769 0.188 70.08)",
  primary: "oklch(0.549 0.113 243.962)",
};

/**
 * The signature 3Lines tile: a rounded 10%-opacity square with a lucide icon in the full color.
 * Used for every dashboard card header, notification row, and module tile.
 */
export function ModuleIcon({
  icon: Icon,
  color = "blue",
  size = "md",
}: {
  icon: LucideIcon;
  color?: ModuleColor;
  size?: "sm" | "md" | "lg";
}) {
  const c = MODULE_COLOR[color];
  const box = size === "lg" ? "h-10 w-10" : size === "sm" ? "h-8 w-8" : "h-9 w-9";
  const ico = size === "lg" ? "h-5 w-5" : "h-4 w-4";
  return (
    <div
      className={`${box} flex shrink-0 items-center justify-center rounded-lg`}
      style={{ backgroundColor: c.replace("oklch(", "oklch(").replace(")", " / 0.1)"), color: c }}
    >
      <Icon className={ico} strokeWidth={2} />
    </div>
  );
}

export { MODULE_COLOR };
