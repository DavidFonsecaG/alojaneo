import postgres from "postgres";

// One-off maintenance: delete a tenant hotel (by slug) and any users left with no
// other hotel membership. Every hotel-scoped table is `on delete cascade` from
// hotels, and login_codes cascades from users, so this removes all of a hotel's
// rooms, rate plans, guests, photos, etc. in one go.
//
// GUARD: refuses a hotel that has any reservations — so it can only ever remove an
// empty/throwaway tenant, never a real one with bookings. Platform-owner users are
// never deleted. Runs in a single transaction (all-or-nothing).
//
// Connection (same precedence as migrate.ts): a connection-string arg, else
// DATABASE_URL. Target slug via CLEANUP_HOTEL_SLUG.
//   CLEANUP_HOTEL_SLUG=smoke-test-hotel pnpm --filter @alojaneo/db cleanup "<conn>"

const args = process.argv.slice(2);
const connArg = args.find((a) => !a.startsWith("--")) || process.env.DATABASE_URL;
const slug = process.env.CLEANUP_HOTEL_SLUG;

if (!slug) {
  console.error("Set CLEANUP_HOTEL_SLUG to the hotel slug to remove.");
  process.exit(1);
}
if (!connArg) {
  console.error("Provide a connection string arg or DATABASE_URL.");
  process.exit(1);
}

function sslForUrl(url: string): "require" | undefined {
  try {
    return new URL(url).hostname.includes(".") ? "require" : undefined;
  } catch {
    return "require";
  }
}

const sql = postgres(connArg, { max: 1, ssl: sslForUrl(connArg), onnotice: () => {} });

async function main() {
  await sql.begin(async (tx) => {
    const [hotel] = await tx`select id, name from hotels where slug = ${slug}`;
    if (!hotel) {
      console.log(`No hotel with slug "${slug}" — nothing to do.`);
      return;
    }

    const [{ count: reservations }] = await tx`
      select count(*)::int as count from reservations where hotel_id = ${hotel.id}
    `;
    if (reservations > 0) {
      throw new Error(
        `Refusing: hotel "${slug}" has ${reservations} reservation(s). ` +
          `This tool only removes empty/throwaway hotels.`,
      );
    }

    // Capture members before the cascade removes the hotel_users rows.
    const members = await tx`
      select user_id from hotel_users where hotel_id = ${hotel.id}
    `;

    const delHotel = await tx`delete from hotels where id = ${hotel.id}`;
    console.log(`Deleted hotel "${hotel.name}" (${slug}): ${delHotel.count} row (+ all cascaded data).`);

    let usersDeleted = 0;
    for (const { user_id } of members) {
      const [{ count: stillMember }] = await tx`
        select count(*)::int as count from hotel_users where user_id = ${user_id}
      `;
      const [u] = await tx`select is_platform_owner from users where id = ${user_id}`;
      if (stillMember === 0 && u && !u.is_platform_owner) {
        await tx`delete from users where id = ${user_id}`; // cascades login_codes
        usersDeleted++;
      }
    }
    console.log(`Deleted ${usersDeleted} orphaned user(s).`);
  });

  await sql.end();
}

main().catch(async (err) => {
  console.error("\nCleanup failed:", err instanceof Error ? err.message : err);
  await sql.end({ timeout: 1 }).catch(() => {});
  process.exit(1);
});
