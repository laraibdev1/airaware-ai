import type { ButtonHTMLAttributes, HTMLAttributes, InputHTMLAttributes } from "react";

export const cn = (...a: (string | false | undefined)[]) => a.filter(Boolean).join(" ");

export const Card = ({ className, ...p }: HTMLAttributes<HTMLElement>) => (
  <section className={cn("rounded-lg border bg-card p-4 sm:p-5 shadow-sm", className)} {...p} />
);

export const CardTitle = ({ className, ...p }: HTMLAttributes<HTMLHeadingElement>) => (
  <h2 className={cn("text-base font-semibold tracking-tight", className)} {...p} />
);

type BP = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "default" | "outline" | "ghost" | "chip";
  pressed?: boolean;
};

export const Button = ({ className, variant = "default", pressed, type = "button", ...p }: BP) => (
  <button
    type={type}
    aria-pressed={pressed}
    className={cn(
      "inline-flex items-center justify-center gap-2 rounded-md text-sm font-medium transition-colors disabled:opacity-50 disabled:pointer-events-none",
      variant === "default" && "min-h-[42px] px-4 bg-primary text-primary-foreground hover:bg-primary/90",
      variant === "outline" && "min-h-[42px] px-4 border bg-transparent hover:bg-muted",
      variant === "ghost" && "min-h-[40px] min-w-[40px] hover:bg-muted",
      variant === "chip" &&
        cn(
          "min-h-[38px] px-3.5 py-1.5 rounded-full border",
          pressed
            ? "bg-primary/15 border-primary/60 text-primary"
            : "hover:bg-muted text-muted-foreground"
        ),
      className
    )}
    {...p}
  />
);

export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => (
  <input
    className={cn(
      "min-h-[42px] w-full rounded-md border bg-muted px-3 text-sm placeholder:text-muted-foreground",
      className
    )}
    {...p}
  />
);
