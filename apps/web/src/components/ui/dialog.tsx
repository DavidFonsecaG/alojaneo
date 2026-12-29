import { useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { Button } from "./button";
import { cn } from "../../lib/utils";

interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children?: ReactNode;
  /**
   * Pinned action row rendered below the scrolling body. Stays fixed while the
   * body scrolls. A submit button here can drive a `<form>` in `children` via
   * the button's `form="<id>"` attribute, since the two live in sibling DOM.
   */
  footer?: ReactNode;
  /**
   * Paint the header in the brand accent (primary background, light text) with
   * a slightly larger title/subtitle. Opt-in per dialog; others stay plain.
   */
  headerAccent?: boolean;
  /** Override the width with an `sm:` class (e.g. `sm:max-w-2xl`); phones
      always get the full-width sheet. */
  className?: string;
}

// Open dialogs, oldest first, so only the top one reacts to the keyboard.
const openDialogs: symbol[] = [];

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Lightweight modal (no Radix). Renders into document.body, closes on Escape
// or backdrop click, and locks body scroll while open.
//
// Layout is a fixed-header / scrolling-body / fixed-footer shell capped at
// 85vh. The body's scroll track sits flush to the card edge (the card clips it
// with the rounded corners); the content padding lives on an inner wrapper so
// the scrollbar never floats inside a gutter.
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  headerAccent,
  className,
}: DialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const idRef = useRef(Symbol("dialog"));

  // Move focus into the dialog on open and hand it back on close.
  useEffect(() => {
    if (!open) return;
    const id = idRef.current;
    openDialogs.push(id);
    const before = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    if (panel && !panel.contains(before)) panel.focus({ preventScroll: true });
    return () => {
      openDialogs.splice(openDialogs.indexOf(id), 1);
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (openDialogs[openDialogs.length - 1] !== idRef.current) return;
      if (e.key === "Escape") {
        // Closing re-renders between listeners, which would make the dialog
        // underneath the top one and close it with the same key press.
        e.stopImmediatePropagation();
        onClose();
        return;
      }
      const panel = panelRef.current;
      if (e.key !== "Tab" || !panel) return;
      const items = [...panel.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
        (el) => el.getClientRects().length > 0,
      );
      const active = document.activeElement;
      const edge = e.shiftKey ? items[0] : items[items.length - 1];
      const outside = !panel.contains(active) || active === panel;
      if (items.length === 0) {
        e.preventDefault();
      } else if (active === edge || outside) {
        e.preventDefault();
        (e.shiftKey ? items[items.length - 1] : items[0]).focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    // Bottom-sheet on phones (anchored to the bottom edge, rises up), centered
    // card from `sm` up.
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <div
        className="absolute inset-0 animate-fade-in bg-primary/40"
        onClick={onClose}
        aria-hidden
      />
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          // Mobile: full-width sheet, rounded top only, rises from the bottom.
          // Desktop: borderless centered card lifted by its shadow.
          "relative z-10 flex max-h-[90dvh] w-full flex-col overflow-hidden outline-none rounded-t-3xl bg-card shadow-xl animate-sheet-up",
          "sm:max-h-[85vh] sm:max-w-lg sm:rounded-3xl sm:animate-fade-in",
          className,
        )}
      >
        {/* Grab-handle affordance — mobile sheet only. */}
        <div className="flex justify-center pt-2.5 sm:hidden" aria-hidden>
          <div className="h-1 w-9 rounded-full bg-border" />
        </div>

        {/* Header — fixed */}
        <div
          className={cn(
            "flex shrink-0 items-start justify-between border-b border-border px-5 py-4",
            headerAccent && "border-b-0 bg-primary text-primary-foreground",
          )}
        >
          <div>
            <h2
              className={cn(
                "font-semibold leading-tight tracking-tight",
                headerAccent && "text-lg",
              )}
            >
              {title}
            </h2>
            {description && (
              <p
                className={cn(
                  "mt-1.5",
                  headerAccent
                    ? "text-[0.95rem] text-white/85"
                    : "text-sm text-muted-foreground",
                )}
              >
                {description}
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            className={cn(
              "-m-2 rounded-lg p-2 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              headerAccent && "text-white/80 hover:text-white",
            )}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body — scrolls; the track is flush to the card edge, padding is
            on the inner wrapper so it never sits in a gutter. */}
        {children ? (
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div className="px-5 py-4">{children}</div>
          </div>
        ) : null}

        {/* Footer — fixed action row below the scrolling body; clears the home
            indicator on phones. */}
        {footer && (
          <div className="flex shrink-0 justify-end gap-2 border-t border-border px-5 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-4">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  description?: string;
  confirmLabel?: string;
  loading?: boolean;
  /** Why the last attempt failed; keeps the dialog open to read it. */
  error?: string;
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Delete",
  loading,
  error,
}: ConfirmDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={onConfirm} disabled={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      {description && (
        <p className="text-sm text-muted-foreground">{description}</p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
    </Dialog>
  );
}
