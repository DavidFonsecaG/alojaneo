import type { ReactNode } from "react";
import { cn } from "../lib/cn";

export function Container({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mx-auto w-full max-w-content px-5 sm:px-8", className)}>
      {children}
    </div>
  );
}

export function Logo({ dark = false }: { dark?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2.5">
      <img
        src="/alojaneo-icon.svg"
        alt=""
        width={34}
        height={34}
        className="h-[34px] w-[34px] rounded-[9px]"
      />
      <span
        className={cn(
          "font-display text-[1.35rem] leading-none",
          dark ? "text-white" : "text-ink",
        )}
      >
        Alojaneo
      </span>
    </span>
  );
}

type ButtonProps = {
  href: string;
  children: ReactNode;
  variant?: "primary" | "ghost" | "light" | "outline-light";
  size?: "md" | "lg";
  className?: string;
  external?: boolean;
};

export function Button({
  href,
  children,
  variant = "primary",
  size = "md",
  className,
  external,
}: ButtonProps) {
  const variants: Record<NonNullable<ButtonProps["variant"]>, string> = {
    // Roof blue — the one loud color, reserved for the main action.
    primary:
      "bg-blue text-white shadow-[0_8px_20px_-8px_rgb(47_123_245_/_0.6)] hover:bg-blue-600",
    // Quiet action on light backgrounds.
    ghost: "text-ink hover:bg-ink/5",
    // Solid light button on the navy hero/CTA bands.
    light: "bg-white text-ink hover:bg-sky",
    // Outlined button on navy bands.
    "outline-light": "text-white ring-1 ring-inset ring-white/35 hover:bg-white/10",
  };
  const sizes = {
    md: "h-11 px-5 text-[0.95rem]",
    lg: "h-[52px] px-7 text-base",
  };
  return (
    <a
      href={href}
      {...(external ? { target: "_blank", rel: "noreferrer" } : {})}
      className={cn(
        "inline-flex select-none items-center justify-center gap-2 rounded-full font-semibold",
        "transition-[background-color,transform,box-shadow] duration-150 ease-out active:scale-[0.97]",
        variants[variant],
        sizes[size],
        className,
      )}
    >
      {children}
    </a>
  );
}
