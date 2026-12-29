import { useEffect, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "./ui/button";
import { Spinner } from "./ui/spinner";
import { useSetupButtonClearance } from "../lib/onboarding";

// One topic on a settings form: what it is on the left, its controls on the
// right (stacked below `lg`).
export function SettingsSection({
  title,
  description,
  children,
}: {
  title: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={title}
      className="grid gap-4 border-b border-border px-4 py-6 last:border-b-0 sm:px-6 lg:grid-cols-[15rem_minmax(0,36rem)] lg:gap-10"
    >
      <div>
        <h2 className="text-sm font-semibold">{title}</h2>
        <div className="mt-1 text-sm text-muted-foreground">{description}</div>
      </div>
      <div className="min-w-0 space-y-5">{children}</div>
    </section>
  );
}

// Stays in view below the form while there is something to save, then
// confirms that it was saved.
export function SaveBar({
  dirty,
  saving,
  saved,
  error,
  onSave,
  onDiscard,
}: {
  dirty: boolean;
  saving: boolean;
  /** Changes on every successful save. */
  saved: number;
  error: string | null;
  onSave: () => void;
  onDiscard: () => void;
}) {
  const [showSaved, setShowSaved] = useState(false);
  const clearSetupButton = useSetupButtonClearance();
  useEffect(() => {
    if (!saved) return;
    setShowSaved(true);
    const t = setTimeout(() => setShowSaved(false), 4000);
    return () => clearTimeout(t);
  }, [saved]);

  if (!dirty && !showSaved) return null;
  return (
    <div
      ref={clearSetupButton}
      className="flex min-h-[3.75rem] flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border bg-card px-4 py-3 sm:px-6"
    >
      {dirty ? (
        <>
          {error ? (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">Unsaved changes</p>
          )}
          <div className="ml-auto flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={onDiscard}
              disabled={saving}
            >
              Discard
            </Button>
            <Button type="button" onClick={onSave} disabled={saving}>
              {saving && <Spinner />}
              Save changes
            </Button>
          </div>
        </>
      ) : (
        <p
          role="status"
          className="flex items-center gap-1.5 text-sm font-medium text-emerald-800"
        >
          <Check className="h-4 w-4" />
          Saved
        </p>
      )}
    </div>
  );
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-label={label}
      className="shrink-0"
      onClick={() => {
        navigator.clipboard
          .writeText(text)
          .then(() => setState("copied"))
          .catch(() => setState("failed"))
          .finally(() => setTimeout(() => setState("idle"), 2000));
      }}
    >
      {state === "copied" ? (
        <Check className="h-4 w-4 text-emerald-700" />
      ) : (
        <Copy className="h-4 w-4" />
      )}
      {state === "copied"
        ? "Copied"
        : state === "failed"
          ? "Couldn't copy"
          : "Copy"}
    </Button>
  );
}
