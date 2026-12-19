import { useEffect, useState, type FormEvent } from "react";
import { Button, Card, Field, Input, Spinner } from "../components/ui";
import { ApiError } from "../lib/api";
import { usePlatformSettings, useUpdatePlatformSettings } from "../lib/hooks";

export function SettingsPage() {
  const settings = usePlatformSettings();
  const update = useUpdatePlatformSettings();

  const [signupsOpen, setSignupsOpen] = useState(true);
  const [defaultCurrency, setDefaultCurrency] = useState("USD");
  const [announcement, setAnnouncement] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (settings.data) {
      setSignupsOpen(settings.data.signups_open);
      setDefaultCurrency(settings.data.default_currency);
      setAnnouncement(settings.data.announcement ?? "");
    }
  }, [settings.data]);

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    update.mutate(
      {
        signupsOpen,
        defaultCurrency: defaultCurrency.trim().toUpperCase(),
        announcement: announcement.trim() === "" ? null : announcement.trim(),
      },
      {
        onSuccess: () => setSaved(true),
        onError: (err) =>
          setError(err instanceof ApiError ? err.message : "Couldn't save."),
      },
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Platform settings
        </h1>
        <p className="text-sm text-muted-foreground">
          Global controls for the whole platform.
        </p>
      </div>

      {settings.isLoading ? (
        <div className="flex justify-center py-12">
          <Spinner />
        </div>
      ) : settings.isError ? (
        <Card className="p-6 text-sm text-destructive">
          {(settings.error as Error).message}
        </Card>
      ) : (
        <Card className="p-5">
          <form onSubmit={submit} className="space-y-5">
            <label className="flex items-start justify-between gap-4">
              <span>
                <span className="text-sm font-medium">New-hotel signups</span>
                <span className="block text-xs text-muted-foreground">
                  When off, the public signup page is refused (closed beta /
                  maintenance).
                </span>
              </span>
              <input
                type="checkbox"
                className="mt-1 h-5 w-5 accent-primary"
                checked={signupsOpen}
                onChange={(e) => setSignupsOpen(e.target.checked)}
              />
            </label>

            <Field label="Default currency (new hotels)" htmlFor="s-currency">
              <Input
                id="s-currency"
                value={defaultCurrency}
                onChange={(e) => setDefaultCurrency(e.target.value)}
                maxLength={8}
                className="max-w-[8rem]"
              />
            </Field>

            <Field label="Announcement banner" htmlFor="s-announcement">
              <textarea
                id="s-announcement"
                value={announcement}
                onChange={(e) => setAnnouncement(e.target.value)}
                maxLength={500}
                rows={3}
                placeholder="Leave empty for no banner"
                className="flex w-full rounded-lg border border-input bg-card px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </Field>

            {error && <p className="text-sm text-destructive">{error}</p>}
            {saved && (
              <p className="text-sm text-emerald-600">Settings saved.</p>
            )}

            <Button type="submit" disabled={update.isPending}>
              {update.isPending && <Spinner />}
              Save settings
            </Button>
          </form>
        </Card>
      )}
    </div>
  );
}
