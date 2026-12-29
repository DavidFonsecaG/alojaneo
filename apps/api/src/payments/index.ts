import { MockPaymentAdapter } from "./mockAdapter.js";
import { PayPhonePaymentAdapter } from "./payphoneAdapter.js";
import { KushkiPaymentAdapter } from "./kushkiAdapter.js";
import { getHotelPaymentConfig } from "./config.js";
import type { PaymentAdapter } from "./types.js";

export * from "./types.js";
export {
  getHotelPaymentConfig,
  saveHotelPaymentConfig,
  type HotelPaymentConfig,
  type SavePaymentConfigInput,
} from "./config.js";

const mock = new MockPaymentAdapter();

// Single source of truth for sandbox vs. production. In test mode the Kushki
// adapter hits the UAT host and the booking engine tokenises with
// `inTestEnvironment: true`. Set PAYMENTS_TEST=true in dev/UAT; leave it unset
// (or explicitly set a KUSHKI_BASE_URL) in production.
export const paymentsTestMode = process.env.PAYMENTS_TEST === "true";

// Per-hotel adapter cache. The signature includes the provider + key presence so
// a settings change takes effect without a server restart.
const cache = new Map<string, { sig: string; adapter: PaymentAdapter }>();

// The mock says "paid" without charging anyone, so it only runs when asked for
// by name, in tests or while developing. Never set this in production.
const mockAllowed = () => process.env.PAYMENTS_MOCK === "true";

// Resolve the active gateway for a hotel from its stored config. Null when the
// hotel hasn't enabled + configured one (or its key can't be decrypted): then
// nobody can be charged, so nothing may be recorded as paid.
export async function getPaymentAdapter(
  hotelId: string,
): Promise<PaymentAdapter | null> {
  const cfg = await getHotelPaymentConfig(hotelId);
  const active = cfg?.enabled && cfg.privateKey ? cfg.provider : "mock";
  if (active === "mock" && !mockAllowed()) return null;
  const sig = `${active}|${cfg?.publicKey ?? ""}|${cfg?.privateKey ? "k" : ""}`;

  const hit = cache.get(hotelId);
  if (hit && hit.sig === sig) return hit.adapter;

  let adapter: PaymentAdapter;
  if (active === "payphone" && cfg?.privateKey) {
    // PayPhone's Bearer token + storeId map onto our private/public key fields.
    adapter = new PayPhonePaymentAdapter(cfg.privateKey, cfg.publicKey ?? "");
  } else if (active === "kushki" && cfg?.privateKey) {
    adapter = new KushkiPaymentAdapter(cfg.privateKey, cfg.publicKey ?? "");
  } else if (mockAllowed()) {
    adapter = mock;
  } else {
    return null;
  }

  cache.set(hotelId, { sig, adapter });
  return adapter;
}

// The amount to collect up front, from the hotel's deposit policy:
//   full        → the whole stay
//   percentage  → that % of the total
//   none/other  → nothing now (pay at the property)
export function computeDepositCents(
  policyType: string | null | undefined,
  percentage: number | null | undefined,
  totalCents: number,
): number {
  if (policyType === "full") return totalCents;
  if (policyType === "percentage" && percentage && percentage > 0) {
    return Math.min(totalCents, Math.round((totalCents * percentage) / 100));
  }
  return 0;
}
