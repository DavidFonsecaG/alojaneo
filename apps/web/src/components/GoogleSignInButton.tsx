import { useEffect, useRef } from "react";

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
const SRC = "https://accounts.google.com/gsi/client";

let scriptPromise: Promise<void> | null = null;
function loadGis(): Promise<void> {
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${SRC}"]`)) return resolve();
    const s = document.createElement("script");
    s.src = SRC;
    s.async = true;
    s.defer = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error("Failed to load Google script"));
    document.head.appendChild(s);
  });
  return scriptPromise;
}

interface GoogleAccounts {
  accounts: {
    id: {
      initialize: (cfg: {
        client_id: string;
        callback: (r: { credential: string }) => void;
      }) => void;
      renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
    };
  };
}
declare global {
  interface Window {
    google?: GoogleAccounts;
  }
}

// Whether Google sign-in is configured for this build.
export function googleEnabled(): boolean {
  return !!CLIENT_ID;
}

// Renders Google's own "Sign in with Google" button (GIS). On success it calls
// onCredential with the ID token, which the caller posts to the API. Renders
// nothing when VITE_GOOGLE_CLIENT_ID is unset, so the feature is inert until
// configured.
export function GoogleSignInButton({
  onCredential,
  text = "signin_with",
  disabled,
}: {
  onCredential: (credential: string) => void;
  text?: "signin_with" | "signup_with" | "continue_with";
  disabled?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const cb = useRef(onCredential);
  cb.current = onCredential;

  useEffect(() => {
    if (!CLIENT_ID) return;
    let cancelled = false;
    loadGis()
      .then(() => {
        if (cancelled || !window.google || !ref.current) return;
        window.google.accounts.id.initialize({
          client_id: CLIENT_ID,
          callback: (r) => cb.current(r.credential),
        });
        ref.current.innerHTML = "";
        window.google.accounts.id.renderButton(ref.current, {
          theme: "outline",
          size: "large",
          text,
          width: 320,
        });
      })
      .catch(() => {
        /* script blocked / offline — button simply won't render */
      });
    return () => {
      cancelled = true;
    };
  }, [text]);

  if (!CLIENT_ID) return null;
  return (
    <div className={disabled ? "pointer-events-none opacity-50" : undefined}>
      <div ref={ref} className="flex justify-center" />
    </div>
  );
}
