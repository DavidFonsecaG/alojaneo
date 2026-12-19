// Verify a Google Identity Services credential (an OpenID Connect ID token).
//
// We validate it against Google's tokeninfo endpoint — Google checks the
// signature and expiry and returns the claims; we then confirm the token was
// issued for *our* app (aud === GOOGLE_CLIENT_ID) and that the email is
// verified. No client secret is needed for the ID-token flow (the token is
// signed by Google and verified via its public keys).

export interface GoogleIdentity {
  email: string;
  sub: string;
  name?: string;
}

interface TokenInfo {
  aud?: string;
  email?: string;
  email_verified?: string | boolean;
  sub?: string;
  name?: string;
  exp?: string;
}

export function googleConfigured(): boolean {
  return !!process.env.GOOGLE_CLIENT_ID;
}

export async function verifyGoogleCredential(
  credential: string,
): Promise<GoogleIdentity> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) throw new Error("Google sign-in is not configured.");

  const res = await fetch(
    "https://oauth2.googleapis.com/tokeninfo?id_token=" +
      encodeURIComponent(credential),
  );
  if (!res.ok) throw new Error("Invalid Google token");

  const p = (await res.json()) as TokenInfo;
  if (p.aud !== clientId) throw new Error("Token audience mismatch");
  if (
    !p.email ||
    (p.email_verified !== true && p.email_verified !== "true")
  ) {
    throw new Error("Google email not verified");
  }
  if (!p.sub) throw new Error("Google token missing subject");

  return {
    email: p.email.toLowerCase(),
    sub: p.sub,
    name: p.name,
  };
}
