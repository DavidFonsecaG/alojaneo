import { useEffect, useState } from "react";
import { CopyButton, SaveBar, SettingsSection } from "./SettingsParts";
import { LoadError } from "./States";
import { Checkbox, Field } from "./ui/field";
import { Input, Select } from "./ui/input";
import { CenteredSpinner } from "./ui/spinner";
import {
  useHotelPaymentSettings,
  useHotelSettings,
  useUpdateHotelPaymentSettings,
  useUpdateHotelSettings,
  type HotelPaymentSettingsInput,
} from "../lib/setup";
import { cn } from "../lib/utils";
import type { DepositPolicyType } from "../types";

const POLICIES: { value: DepositPolicyType; title: string; body: string }[] = [
  {
    value: "none",
    title: "Nothing",
    body: "Guests pay everything at the hotel.",
  },
  {
    value: "percentage",
    title: "Part of the stay",
    body: "The rest is due at the hotel.",
  },
  { value: "full", title: "The whole stay", body: "Nothing left to pay later." },
];

// We store both credentials generically; each company names them differently.
const PROVIDERS: Record<
  string,
  { name: string; pub: string; priv: string; help: string }
> = {
  kushki: {
    name: "Kushki",
    pub: "Public merchant ID",
    priv: "Private merchant ID",
    help: "In your Kushki console, under Developers, then Credentials.",
  },
  payphone: {
    name: "PayPhone",
    pub: "Store ID",
    priv: "API token",
    help: "In your PayPhone business console.",
  },
};

// How much guests pay when they book online, and the company that charges
// their card. One form, because a deposit needs a company to charge it.
export function PaymentSettings({
  onDirtyChange,
}: {
  onDirtyChange: (dirty: boolean) => void;
}) {
  const settings = useHotelSettings();
  const gateway = useHotelPaymentSettings();
  const updateSettings = useUpdateHotelSettings();
  const updateGateway = useUpdateHotelPaymentSettings();

  const [policy, setPolicy] = useState<DepositPolicyType>("none");
  const [percentage, setPercentage] = useState("30");
  const [provider, setProvider] = useState("mock");
  const [publicKey, setPublicKey] = useState("");
  const [privateKey, setPrivateKey] = useState(""); // write-only; blank = keep
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(0);

  const s = settings.data;
  const g = gateway.data;
  function resetPolicy() {
    if (!s) return;
    setPolicy(s.deposit_policy_type);
    setPercentage(String(s.deposit_percentage ?? 30));
  }
  function resetGateway() {
    if (!g) return;
    setProvider(g.provider);
    setPublicKey(g.publicKey ?? "");
    setPrivateKey("");
    setEnabled(g.enabled);
  }
  useEffect(resetPolicy, [s?.deposit_policy_type, s?.deposit_percentage]);
  useEffect(resetGateway, [g?.provider, g?.publicKey, g?.enabled]);

  const policyDirty =
    !!s &&
    (policy !== s.deposit_policy_type ||
      (policy === "percentage" &&
        percentage !== String(s.deposit_percentage ?? 30)));
  const gatewayDirty =
    !!g &&
    (provider !== g.provider ||
      publicKey !== (g.publicKey ?? "") ||
      privateKey !== "" ||
      enabled !== g.enabled);
  const dirty = policyDirty || gatewayDirty;
  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

  const company = PROVIDERS[provider]; // undefined for "mock": none chosen
  // A saved key belongs to the company it was saved for.
  const hasSavedKey = !!g?.hasPrivateKey && provider === g.provider;
  const charges =
    enabled && !!company && (hasSavedKey || privateKey.trim() !== "");

  async function save() {
    const percent = Number(percentage);
    if (
      policy === "percentage" &&
      !(Number.isInteger(percent) && percent >= 1 && percent <= 100)
    ) {
      setError("Enter a whole percentage from 1 to 100.");
      return;
    }
    if (company && enabled && !publicKey.trim()) {
      setError(`Enter your ${company.name} ${company.pub}.`);
      return;
    }
    if (company && enabled && !hasSavedKey && !privateKey.trim()) {
      setError(`Enter your ${company.name} ${company.priv}.`);
      return;
    }
    setError(null);
    try {
      // The gateway first: if it fails, no deposit is switched on without it.
      if (g && gatewayDirty) {
        const input: HotelPaymentSettingsInput = {};
        if (provider !== g.provider) {
          input.provider = provider;
          // Never keep the previous company's key for the new one.
          if (g.hasPrivateKey) input.privateKey = "";
        }
        if (publicKey !== (g.publicKey ?? ""))
          input.publicKey = publicKey.trim() || null;
        if (privateKey.trim()) input.privateKey = privateKey.trim();
        if (enabled !== g.enabled) input.enabled = enabled;
        await updateGateway.mutateAsync(input);
        setPrivateKey("");
      }
      if (policyDirty) {
        await updateSettings.mutateAsync({
          depositPolicyType: policy,
          ...(policy === "percentage" ? { depositPercentage: percent } : {}),
        });
      }
      setSaved(Date.now());
    } catch (e) {
      setError(`Couldn't save: ${(e as Error).message}`);
    }
  }

  if (settings.isLoading || gateway.isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <CenteredSpinner label="Loading payment settings…" />
      </div>
    );
  }
  if (!s || !g) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <LoadError
          title="Couldn't load payment settings"
          body="Check your connection and try again."
          onRetry={() => {
            void settings.refetch();
            void gateway.refetch();
          }}
          retrying={settings.isFetching || gateway.isFetching}
        />
      </div>
    );
  }

  const amount =
    policy === "full" ? "the whole stay" : `${percentage || "…"}% of the stay`;

  return (
    <>
      <div className="setup-button-space min-h-0 flex-1 overflow-y-auto">
        {/* What the choices below add up to. Without a working gateway the
            API collects nothing, whatever the deposit says. */}
        <p
          className={cn(
            "mx-4 mt-4 rounded-2xl px-4 py-3 text-sm sm:mx-6 sm:mt-6",
            policy !== "none" && !charges
              ? "bg-amber-50 text-amber-900"
              : "bg-muted text-foreground",
          )}
        >
          {policy === "none" ? (
            "Guests book online without paying, and pay everything at the hotel."
          ) : charges ? (
            <>
              Guests pay {amount} by card with {company.name} when they book
              online.
            </>
          ) : (
            <>
              <strong className="font-semibold">
                Guests can't pay {amount} online yet.
              </strong>{" "}
              Connect Kushki or PayPhone below. Until then, they book without
              paying and pay everything at the hotel.
            </>
          )}
        </p>

        <SettingsSection
          title="Pay when booking"
          description="How much guests pay up front on your booking page."
        >
          <fieldset>
            <legend className="sr-only">How much guests pay up front</legend>
            <div className="divide-y divide-border rounded-2xl border border-border">
              {POLICIES.map((o) => (
                <div
                  key={o.value}
                  className="flex min-h-[3.75rem] items-center gap-3 px-4 py-2.5"
                >
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                    <input
                      type="radio"
                      name="deposit-policy"
                      value={o.value}
                      checked={policy === o.value}
                      onChange={() => setPolicy(o.value)}
                      className="h-4 w-4 shrink-0 accent-primary"
                    />
                    <span className="min-w-0 text-sm">
                      <span className="block font-medium">{o.title}</span>
                      <span className="block text-muted-foreground">
                        {o.body}
                      </span>
                    </span>
                  </label>
                  {o.value === "percentage" && policy === "percentage" && (
                    <span className="flex shrink-0 items-center gap-1.5 text-sm">
                      <Input
                        type="number"
                        inputMode="numeric"
                        min={1}
                        max={100}
                        aria-label="Percentage of the stay"
                        value={percentage}
                        onChange={(e) => setPercentage(e.target.value)}
                        className="w-20"
                      />
                      %
                    </span>
                  )}
                </div>
              ))}
            </div>
          </fieldset>
        </SettingsSection>

        <SettingsSection
          title="Card payments"
          description="The company that charges guests' cards for you. You need an account with them."
        >
          <Field label="Company" htmlFor="pay-provider">
            <Select
              id="pay-provider"
              value={provider}
              onChange={(e) => {
                const next = e.target.value;
                setProvider(next);
                setPublicKey(next === g.provider ? (g.publicKey ?? "") : "");
                setPrivateKey("");
              }}
            >
              <option value="mock">None</option>
              <option value="kushki">Kushki</option>
              <option value="payphone">PayPhone</option>
            </Select>
          </Field>

          {company && (
            <>
              <Field
                label={company.pub}
                htmlFor="pay-public"
                hint={company.help}
              >
                <Input
                  id="pay-public"
                  value={publicKey}
                  onChange={(e) => setPublicKey(e.target.value)}
                  autoComplete="off"
                />
              </Field>
              <Field
                label={company.priv}
                htmlFor="pay-private"
                hint={
                  hasSavedKey
                    ? "One is saved. Leave this blank to keep it."
                    : "Stored encrypted. You won't be able to see it again here."
                }
              >
                <Input
                  id="pay-private"
                  type="password"
                  value={privateKey}
                  onChange={(e) => setPrivateKey(e.target.value)}
                  placeholder={hasSavedKey ? "••••••••" : ""}
                  autoComplete="new-password"
                />
              </Field>
            </>
          )}

          {company && (
            <Checkbox
              id="pay-enabled"
              checked={enabled}
              onChange={setEnabled}
              label="Take card payments on the booking page"
            />
          )}

          {company && provider === g.provider && g.webhookUrl && (
            <div className="space-y-1.5">
              <div className="text-sm font-medium">Webhook URL</div>
              <div className="flex items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg bg-muted px-3 py-2 text-xs">
                  {g.webhookUrl}
                </code>
                <CopyButton text={g.webhookUrl} label="Copy webhook URL" />
              </div>
              <p className="text-xs text-muted-foreground">
                Paste it into your {company.name} account, so a payment is
                recorded even if the guest closes the page.
              </p>
            </div>
          )}
        </SettingsSection>
      </div>

      <SaveBar
        dirty={dirty}
        saving={updateGateway.isPending || updateSettings.isPending}
        saved={saved}
        error={error}
        onSave={() => void save()}
        onDiscard={() => {
          resetPolicy();
          resetGateway();
          setError(null);
        }}
      />
    </>
  );
}
