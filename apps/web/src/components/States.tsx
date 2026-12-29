import type { ReactNode } from "react";
import { Button } from "./ui/button";
import { Spinner } from "./ui/spinner";

export function ErrorBox({ message }: { message: string }) {
  return (
    <div className="rounded-md border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
      {message}
    </div>
  );
}

// A failed load. Never render an empty state for this: "nothing here" and "we
// couldn't check" mean very different things at a front desk.
export function LoadError({
  title,
  body,
  onRetry,
  retrying,
}: {
  title: string;
  body: string;
  onRetry: () => void;
  retrying: boolean;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center px-6 py-10 text-center"
    >
      <p className="font-semibold">{title}</p>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{body}</p>
      <Button className="mt-4" onClick={onRetry} disabled={retrying}>
        {retrying && <Spinner />}
        Try again
      </Button>
    </div>
  );
}

// Slim warning above data that is still on screen but could not be refreshed.
export function StaleNotice({
  updatedAt,
  onRetry,
  retrying,
}: {
  updatedAt: number;
  onRetry: () => void;
  retrying: boolean;
}) {
  const time = new Date(updatedAt).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900"
    >
      <span>Couldn't refresh. This was last updated at {time}.</span>
      <Button size="sm" variant="outline" onClick={onRetry} disabled={retrying}>
        {retrying && <Spinner />}
        Try again
      </Button>
    </div>
  );
}

export function EmptyBox({
  icon,
  title,
  body,
}: {
  icon: ReactNode;
  title: string;
  body: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border py-20 text-center">
      {icon && <div className="mb-3">{icon}</div>}
      <p className="font-medium">{title}</p>
      <p className="mt-1 text-sm text-muted-foreground">{body}</p>
    </div>
  );
}
