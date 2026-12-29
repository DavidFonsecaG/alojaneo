import { useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  UploadCloud,
  FileSpreadsheet,
  ChevronDown,
  Loader2,
} from "lucide-react";
import { PageHeader } from "../components/Layout";
import { StatusBadge } from "../components/StatusBadge";
import { Button, buttonVariants } from "../components/ui/button";
import { parseCsv } from "../lib/csv";
import {
  autoMap,
  buildPreview,
  looksLikeLittleHotelier,
  useImportReservations,
  IMPORT_FIELDS,
  type FieldMap,
  type PreviewRow,
  type ImportResult,
} from "../lib/import";
import { useRoomTypes, useRooms } from "../lib/setup";
import { formatMoney, formatDate, nights } from "../lib/format";
import { useSetupButtonClearance } from "../lib/onboarding";
import { cn } from "../lib/utils";

type Stage = "upload" | "review" | "done";

export function ImportReservationsPage() {
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);
  const importMut = useImportReservations();
  const clearSetupButton = useSetupButtonClearance();

  const [stage, setStage] = useState<Stage>("upload");
  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rawRows, setRawRows] = useState<Record<string, string>[]>([]);
  const [map, setMap] = useState<FieldMap>({});
  const [isLH, setIsLH] = useState(false);
  const [parseError, setParseError] = useState<string | null>(null);
  const [showMapping, setShowMapping] = useState(false);
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [sent, setSent] = useState<PreviewRow[]>([]);

  const { data: roomTypes } = useRoomTypes();
  const { data: rooms } = useRooms();

  const inventory = useMemo(
    () => ({
      roomNumbers: new Set((rooms ?? []).map((r) => r.room_number)),
      roomTypeNames: new Set(
        (roomTypes ?? []).map((t) => t.name.normalize("NFC").trim().toLowerCase()),
      ),
    }),
    [rooms, roomTypes],
  );

  const preview = useMemo(
    () => (rawRows.length ? buildPreview(rawRows, map, inventory) : []),
    [rawRows, map, inventory],
  );

  const counts = useMemo(() => {
    let ok = 0;
    let warn = 0;
    let error = 0;
    for (const r of preview) {
      if (r.kind === "ok") ok++;
      else if (r.kind === "warn") warn++;
      else error++;
    }
    return { ok, warn, error, importable: ok + warn };
  }, [preview]);

  function handleFile(file: File) {
    setParseError(null);
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const { headers: h, rows } = parseCsv(String(reader.result ?? ""));
        if (rows.length === 0) {
          setParseError("That file has no data rows.");
          return;
        }
        setHeaders(h);
        setRawRows(rows);
        const detected = looksLikeLittleHotelier(h);
        setIsLH(detected);
        setMap(autoMap(h));
        setShowMapping(!detected);
        setStage("review");
      } catch {
        setParseError("Couldn't read that file as CSV.");
      }
    };
    reader.onerror = () => setParseError("Couldn't read that file.");
    reader.readAsText(file);
  }

  async function runImport() {
    const rows = preview.filter((r) => r.payload).map((r) => r.payload!);
    setSent(preview.filter((r) => r.payload));
    const res = await importMut.mutateAsync({
      source: "little_hotelier",
      channel: "little_hotelier",
      rows,
    });
    setResult(res);
    setStage("done");
  }

  function reset() {
    setStage("upload");
    setFileName("");
    setHeaders([]);
    setRawRows([]);
    setMap({});
    setResult(null);
    setSent([]);
    setParseError(null);
  }

  const visibleRows = onlyIssues
    ? preview.filter((r) => r.kind !== "ok")
    : preview;

  return (
    <div className="flex h-full flex-col gap-3">
      <PageHeader
        title="Import reservations"
        description="Bring bookings over from another system via CSV"
        actions={
          <Link to="/reservations" className={buttonVariants({ variant: "outline" })}>
            <ArrowLeft className="h-4 w-4" />
            Back
          </Link>
        }
      />

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain rounded-3xl bg-card p-4 shadow-panel sm:p-6">
        {stage === "upload" && (
          <UploadStage
            fileRef={fileRef}
            onFile={handleFile}
            error={parseError}
          />
        )}

        {stage === "review" && (
          <div className="flex flex-col gap-5">
            {/* Source summary */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <FileSpreadsheet className="h-5 w-5" />
                </span>
                <div>
                  <div className="font-medium">{fileName}</div>
                  <div className="text-sm text-muted-foreground">
                    {preview.length} rows
                    {isLH && " · Little Hotelier format detected"}
                  </div>
                </div>
              </div>
              <Button variant="ghost" size="sm" onClick={reset}>
                Choose a different file
              </Button>
            </div>

            {/* Count summary */}
            <div className="grid grid-cols-3 gap-3">
              <Stat label="Ready" value={counts.ok} tone="ok" />
              <Stat label="With warnings" value={counts.warn} tone="warn" />
              <Stat label="Will be skipped" value={counts.error} tone="error" />
            </div>

            {/* Column mapping (collapsible) */}
            <div className="rounded-2xl border border-border">
              <button
                type="button"
                onClick={() => setShowMapping((s) => !s)}
                className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium"
              >
                <span>Column mapping</span>
                <ChevronDown
                  className={cn(
                    "h-4 w-4 text-muted-foreground transition-transform",
                    showMapping && "rotate-180",
                  )}
                />
              </button>
              {showMapping && (
                <div className="grid gap-3 border-t border-border p-4 sm:grid-cols-2">
                  {IMPORT_FIELDS.map((f) => (
                    <label key={f.field} className="flex flex-col gap-1 text-sm">
                      <span className="font-medium">
                        {f.label}
                        {f.required && <span className="text-destructive"> *</span>}
                      </span>
                      <select
                        value={map[f.field] ?? ""}
                        onChange={(e) =>
                          setMap((m) => ({
                            ...m,
                            [f.field]: e.target.value || undefined,
                          }))
                        }
                        className="h-9 rounded-lg border border-input bg-card px-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <option value="">— not mapped —</option>
                        {headers.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                      {f.hint && (
                        <span className="text-xs text-muted-foreground">{f.hint}</span>
                      )}
                    </label>
                  ))}
                </div>
              )}
            </div>

            {/* Preview table */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold">Preview</h2>
              <label className="flex items-center gap-2 text-sm text-muted-foreground">
                <input
                  type="checkbox"
                  checked={onlyIssues}
                  onChange={(e) => setOnlyIssues(e.target.checked)}
                  className="h-4 w-4 rounded border-input"
                />
                Show only rows with issues
              </label>
            </div>

            <div className="overflow-x-auto rounded-2xl border border-border">
              <table className="w-full min-w-[720px] text-sm">
                <thead className="bg-muted/50 text-left text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Guest</th>
                    <th className="px-3 py-2 font-medium">Dates</th>
                    <th className="px-3 py-2 font-medium">Rooms</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-3 py-2 text-right font-medium">Total</th>
                    <th className="px-3 py-2 font-medium">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {visibleRows.map((r) => (
                    <tr
                      key={r.index}
                      className={cn(
                        r.kind === "error" && "bg-destructive/5",
                        r.kind === "warn" && "bg-amber-50/60",
                      )}
                    >
                      <td className="px-3 py-2">
                        <div className="font-medium">{r.guestName}</div>
                        <div className="text-xs text-muted-foreground">
                          {r.email || "—"}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">
                        {r.checkIn ? (
                          <>
                            {formatDate(r.checkIn)} → {formatDate(r.checkOut)}
                            <span className="ml-1 text-xs">
                              ({r.checkIn && r.checkOut ? nights(r.checkIn, r.checkOut) : 0}n)
                            </span>
                          </>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <div className="flex flex-wrap gap-1">
                          {r.rooms.map((room, i) => (
                            <span
                              key={i}
                              className={cn(
                                "inline-flex items-center rounded-md px-1.5 py-0.5 text-xs",
                                room.resolvedBy === "number" &&
                                  "bg-muted text-foreground",
                                room.resolvedBy === "type" &&
                                  "bg-amber-100 text-amber-800",
                                room.resolvedBy === "none" &&
                                  "bg-destructive/10 text-destructive line-through",
                              )}
                            >
                              {room.label}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">
                        <StatusBadge status={r.status} />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">
                        {formatMoney(r.totalCents)}
                      </td>
                      <td className="px-3 py-2">
                        {r.issues.length > 0 ? (
                          <span
                            className={cn(
                              "flex items-start gap-1.5 text-xs",
                              r.kind === "error"
                                ? "text-destructive"
                                : "text-amber-700",
                            )}
                          >
                            {r.kind === "error" ? (
                              <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            ) : (
                              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            )}
                            <span>{r.issues.join("; ")}</span>
                          </span>
                        ) : (
                          <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {importMut.isError && (
              <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                {(importMut.error as Error).message}
              </div>
            )}

            {/* Action bar */}
            <div
              ref={clearSetupButton}
              className="sticky bottom-0 -mx-4 flex items-center justify-between gap-3 border-t border-border bg-card px-4 py-3 sm:-mx-6 sm:px-6"
            >
              <p className="text-sm text-muted-foreground">
                {counts.importable} booking{counts.importable === 1 ? "" : "s"} will
                be imported
                {counts.error > 0 && `, ${counts.error} skipped`}.
              </p>
              <Button
                onClick={runImport}
                disabled={counts.importable === 0 || importMut.isPending}
              >
                {importMut.isPending && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                Import {counts.importable} booking
                {counts.importable === 1 ? "" : "s"}
              </Button>
            </div>
          </div>
        )}

        {stage === "done" && result && (
          <ResultStage
            result={result}
            sent={sent}
            onReset={reset}
            onDone={() => navigate("/reservations")}
          />
        )}
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "ok" | "warn" | "error";
}) {
  const toneCls =
    tone === "ok"
      ? "text-emerald-600"
      : tone === "warn"
        ? "text-amber-600"
        : "text-destructive";
  return (
    <div className="rounded-2xl border border-border p-3">
      <div className={cn("text-2xl font-semibold tabular-nums", toneCls)}>
        {value}
      </div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

function UploadStage({
  fileRef,
  onFile,
  error,
}: {
  fileRef: React.RefObject<HTMLInputElement>;
  onFile: (file: File) => void;
  error: string | null;
}) {
  const [dragging, setDragging] = useState(false);
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4 py-6">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          const file = e.dataTransfer.files?.[0];
          if (file) onFile(file);
        }}
        onClick={() => fileRef.current?.click()}
        className={cn(
          "flex cursor-pointer flex-col items-center gap-3 rounded-3xl border-2 border-dashed p-10 text-center transition-colors",
          dragging
            ? "border-primary bg-primary/5"
            : "border-border hover:border-primary/50 hover:bg-accent/40",
        )}
      >
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <UploadCloud className="h-7 w-7" />
        </span>
        <div>
          <p className="font-medium">Drop a CSV here, or click to choose</p>
          <p className="mt-1 text-sm text-muted-foreground">
            A reservations export from Little Hotelier (or any PMS) in CSV form
          </p>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept=".csv,text/csv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onFile(file);
            e.target.value = ""; // allow re-selecting the same file
          }}
        />
      </div>

      {error && (
        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="rounded-2xl bg-muted/40 p-4 text-sm text-muted-foreground">
        <p className="font-medium text-foreground">How it works</p>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          <li>Little Hotelier columns are mapped automatically — you can adjust them.</li>
          <li>Multi-room bookings become one reservation with several rooms.</li>
          <li>Rooms are matched by number, falling back to any free room of the type.</li>
          <li>
            Re-running the same file is safe — already-imported bookings are
            skipped by their reference.
          </li>
        </ul>
      </div>
    </div>
  );
}

function ResultStage({
  result,
  sent,
  onReset,
  onDone,
}: {
  result: ImportResult;
  sent: PreviewRow[];
  onReset: () => void;
  onDone: () => void;
}) {
  // Map each result back to the row we sent, for a friendly label.
  const notable = result.results.filter((r) => r.status !== "imported");
  return (
    <div className="mx-auto flex max-w-xl flex-col gap-5 py-4">
      <div className="flex flex-col items-center gap-2 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
          <CheckCircle2 className="h-7 w-7" />
        </span>
        <h2 className="text-xl font-semibold">Import complete</h2>
        <p className="text-sm text-muted-foreground">
          {result.imported} imported · {result.skipped} skipped ·{" "}
          {result.errors} error{result.errors === 1 ? "" : "s"}
        </p>
      </div>

      <div className="grid grid-cols-3 gap-3">
        <Stat label="Imported" value={result.imported} tone="ok" />
        <Stat label="Skipped" value={result.skipped} tone="warn" />
        <Stat label="Errors" value={result.errors} tone="error" />
      </div>

      {notable.length > 0 && (
        <div className="rounded-2xl border border-border">
          <div className="border-b border-border px-4 py-2 text-sm font-medium">
            Not imported ({notable.length})
          </div>
          <ul className="max-h-72 divide-y divide-border overflow-y-auto text-sm">
            {notable.map((r) => (
              <li key={r.row} className="flex items-start gap-2 px-4 py-2">
                {r.status === "error" ? (
                  <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-destructive" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                )}
                <span>
                  <span className="font-medium">
                    {sent[r.row]?.guestName ?? `Row ${r.row + 1}`}
                  </span>
                  <span className="text-muted-foreground"> — {r.reason}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex items-center justify-end gap-2">
        <Button variant="outline" onClick={onReset}>
          Import another file
        </Button>
        <Button onClick={onDone}>View reservations</Button>
      </div>
    </div>
  );
}
