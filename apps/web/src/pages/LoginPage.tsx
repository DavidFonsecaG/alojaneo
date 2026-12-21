import {
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { useNavigate, useLocation, Navigate } from "react-router-dom";
import { Check, Eye, EyeOff } from "lucide-react";
import { useAuth } from "../lib/auth";
import { ApiError } from "../lib/api";
import { Button } from "../components/ui/button";
import { Input, Label } from "../components/ui/input";
import { Spinner } from "../components/ui/spinner";
import {
  GoogleSignInButton,
  googleEnabled,
} from "../components/GoogleSignInButton";

type Mode = "login" | "signup" | "reset";

interface LocationState {
  from?: { pathname: string };
}

const HIGHLIGHTS = [
  "No double-booking",
  "Direct booking engine",
  "Housekeeping & payments",
];

// Mirrors the server's slug generation so signup can preview the booking URL.
// The server still owns the final (unique) slug.
function slugify(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

// Segmented 6-digit code input with auto-advance, backspace, arrows and paste.
function OtpInput({
  value,
  onChange,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const chars = Array.from({ length: 6 }, (_, i) => value[i] ?? "");

  function setAt(i: number, digit: string) {
    const next = (value.slice(0, i) + digit + value.slice(i + 1))
      .slice(0, 6)
      .replace(/\D/g, "");
    onChange(next);
  }

  function onBoxChange(i: number, raw: string) {
    const d = raw.replace(/\D/g, "");
    if (!d) {
      setAt(i, "");
      return;
    }
    setAt(i, d[d.length - 1]);
    if (i < 5) refs.current[i + 1]?.focus();
  }

  function onKeyDown(i: number, e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Backspace" && !chars[i] && i > 0) {
      refs.current[i - 1]?.focus();
    } else if (e.key === "ArrowLeft" && i > 0) {
      e.preventDefault();
      refs.current[i - 1]?.focus();
    } else if (e.key === "ArrowRight" && i < 5) {
      e.preventDefault();
      refs.current[i + 1]?.focus();
    }
  }

  function onPaste(e: ClipboardEvent<HTMLDivElement>) {
    const text = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!text) return;
    e.preventDefault();
    onChange(text);
    refs.current[Math.min(text.length, 5)]?.focus();
  }

  return (
    <div className="flex gap-2" onPaste={onPaste}>
      {chars.map((c, i) => (
        <input
          key={i}
          ref={(el) => {
            refs.current[i] = el;
          }}
          inputMode="numeric"
          autoComplete={i === 0 ? "one-time-code" : "off"}
          maxLength={1}
          value={c}
          disabled={disabled}
          autoFocus={i === 0}
          aria-label={`Digit ${i + 1}`}
          onChange={(e) => onBoxChange(i, e.target.value)}
          onKeyDown={(e) => onKeyDown(i, e)}
          onFocus={(e) => e.currentTarget.select()}
          className="h-14 w-full rounded-xl border border-input bg-card text-center text-xl font-semibold tabular-nums shadow-sm transition-colors focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      ))}
    </div>
  );
}

export function LoginPage() {
  const {
    isAuthenticated,
    login,
    verifyCode,
    signup,
    signupVerify,
    googleLogin,
    googleSignup,
    forgotPassword,
    resetPassword,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [mode, setMode] = useState<Mode>("login");
  const [step, setStep] = useState<"credentials" | "code">("credentials");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // Form fields
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [code, setCode] = useState("");
  const [hotelName, setHotelName] = useState("");
  const [ticket, setTicket] = useState("");
  const [agreed, setAgreed] = useState(false);

  const redirectTo =
    (location.state as LocationState)?.from?.pathname ?? "/reservations";

  if (isAuthenticated) {
    return <Navigate to={redirectTo} replace />;
  }

  const isSignup = mode === "signup";
  const isReset = mode === "reset";
  const codeStep = step === "code";

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (isReset && step === "credentials") {
        // Step 1: email a reset code (always the same response — no probing).
        const res = await forgotPassword(email);
        setEmail(res.email);
        setCode("");
        setStep("code");
      } else if (isReset) {
        // Step 2: confirm the code, set the new password, and sign in.
        await resetPassword(email, code, newPassword);
        navigate(redirectTo, { replace: true });
      } else if (isSignup && step === "credentials") {
        if (!agreed) {
          setError("Please accept the Terms and Privacy Policy to continue.");
          return;
        }
        // Step 1: email a verification code, then move to the code step.
        const res = await signup({ hotelName, email, password });
        setEmail(res.email);
        setTicket(res.ticket);
        setCode("");
        setStep("code");
      } else if (isSignup) {
        // Step 2: confirm the code → creates the account + signs in.
        await signupVerify(ticket, code);
        navigate(redirectTo, { replace: true });
      } else if (step === "credentials") {
        await login(email, password);
        setCode("");
        setStep("code");
      } else {
        await verifyCode(email, code);
        navigate(redirectTo, { replace: true });
      }
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Something went wrong. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function onGoogleCredential(credential: string) {
    setError(null);
    if (isSignup && !hotelName.trim()) {
      setError("Enter your hotel name first, then continue with Google.");
      return;
    }
    if (isSignup && !agreed) {
      setError("Please accept the Terms and Privacy Policy to continue.");
      return;
    }
    setSubmitting(true);
    try {
      if (isSignup) await googleSignup(credential, hotelName.trim());
      else await googleLogin(credential);
      navigate(redirectTo, { replace: true });
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : "Google sign-in failed. Please try again.",
      );
    } finally {
      setSubmitting(false);
    }
  }

  function switchMode() {
    setMode(isSignup ? "login" : "signup");
    setStep("credentials");
    setTicket("");
    setError(null);
  }

  function startReset() {
    setMode("reset");
    setStep("credentials");
    setPassword("");
    setNewPassword("");
    setCode("");
    setError(null);
  }

  function backToLogin() {
    setMode("login");
    setStep("credentials");
    setCode("");
    setNewPassword("");
    setError(null);
  }

  function backToCredentials() {
    setStep("credentials");
    setCode("");
    setTicket("");
    setNewPassword("");
    setError(null);
  }

  const heading = codeStep
    ? "Check your email"
    : isReset
      ? "Reset your password"
      : isSignup
        ? "Get started now"
        : "Welcome back";

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-neutral-200 px-4 py-12">
      {/* Light, airy backdrop — a bright spotlight behind the card fading to a
          soft neutral at the edges, over a faint dot grid for texture. */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_34%,#ffffff_0%,rgba(255,255,255,0.6)_30%,transparent_62%)]"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-60 bg-[radial-gradient(rgba(16,24,40,0.05)_1px,transparent_1px)] [background-size:22px_22px]"
      />

      <div className="relative z-10 w-full max-w-md animate-fade-in">
        <div className="rounded-3xl bg-card p-8 shadow-xl ring-1 ring-black/5 sm:p-10">
          {/* Brand lockup */}
          <div className="flex items-center justify-center gap-2">
            <img src="/alojaneo-icon.svg" alt="" className="size-9 rounded-xl" />
            <span className="font-brand text-xl font-extrabold tracking-[-0.02em] text-[#15233F]">
              Alojaneo
            </span>
          </div>

          <h1 className="mt-7 text-center text-2xl font-semibold tracking-tight">
            {heading}
          </h1>
          <p className="mt-1.5 text-center text-sm text-muted-foreground">
            {codeStep ? (
              <>
                Enter the 6-digit code we sent to{" "}
                <span className="font-medium text-foreground">{email}</span>
                {isReset ? " and choose a new password." : "."}
              </>
            ) : isReset ? (
              "Enter your account email and we'll send a reset code."
            ) : isSignup ? (
              "Create your hotel account to get going."
            ) : (
              "Sign in to your dashboard."
            )}
          </p>

          <form onSubmit={onSubmit} className="mt-7 space-y-4">
            {codeStep && (
              <>
                <div className="space-y-2">
                  <Label htmlFor="code">
                    {isReset ? "Reset code" : "Verification code"}
                  </Label>
                  <OtpInput
                    value={code}
                    onChange={setCode}
                    disabled={submitting}
                  />
                </div>
                {isReset && (
                  <div className="space-y-1.5">
                    <Label htmlFor="newPassword">New password</Label>
                    <div className="relative">
                      <Input
                        id="newPassword"
                        type={showPassword ? "text" : "password"}
                        value={newPassword}
                        onChange={(e) => setNewPassword(e.target.value)}
                        placeholder="min 8 chars"
                        autoComplete="new-password"
                        minLength={8}
                        required
                        className="pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        aria-label={
                          showPassword ? "Hide password" : "Show password"
                        }
                        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
            {!codeStep && isSignup && (
              <div className="space-y-1.5">
                <Label htmlFor="hotelName">Hotel name</Label>
                <Input
                  id="hotelName"
                  value={hotelName}
                  onChange={(e) => setHotelName(e.target.value)}
                  placeholder="Hotel Miramar"
                  required
                />
                {hotelName.trim() && (
                  <p className="text-xs text-muted-foreground">
                    Your booking page:{" "}
                    <span className="font-medium text-foreground">
                      …/{slugify(hotelName) || "your-hotel"}
                    </span>
                  </p>
                )}
              </div>
            )}

            {!codeStep && (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="email">Email address</Label>
                  <Input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="you@hotel.com"
                    autoComplete="email"
                    required
                  />
                </div>

                {!isReset && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="password">Password</Label>
                      {!isSignup && (
                        <button
                          type="button"
                          onClick={startReset}
                          className="text-xs font-medium text-muted-foreground hover:text-foreground hover:underline"
                        >
                          Forgot password?
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <Input
                        id="password"
                        type={showPassword ? "text" : "password"}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder={isSignup ? "min 8 chars" : "••••••••"}
                        autoComplete={
                          isSignup ? "new-password" : "current-password"
                        }
                        minLength={isSignup ? 8 : undefined}
                        required
                        className="pr-10"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((s) => !s)}
                        aria-label={
                          showPassword ? "Hide password" : "Show password"
                        }
                        className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-muted-foreground hover:text-foreground"
                      >
                        {showPassword ? (
                          <EyeOff className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}

            {isSignup && !codeStep && (
              <label className="flex items-start gap-2 text-sm text-muted-foreground">
                <input
                  type="checkbox"
                  checked={agreed}
                  onChange={(e) => setAgreed(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-primary"
                />
                <span>
                  I agree to the{" "}
                  <a
                    href="https://alojaneo.com/terms"
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-foreground hover:underline"
                  >
                    Terms
                  </a>{" "}
                  and{" "}
                  <a
                    href="https://alojaneo.com/privacy"
                    target="_blank"
                    rel="noreferrer"
                    className="font-medium text-foreground hover:underline"
                  >
                    Privacy Policy
                  </a>
                  .
                </span>
              </label>
            )}

            {error && (
              <p className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </p>
            )}

            <Button
              type="submit"
              size="lg"
              className="w-full"
              disabled={
                submitting ||
                (codeStep && code.length !== 6) ||
                (isReset && codeStep && newPassword.trim().length < 8)
              }
            >
              {submitting && <Spinner />}
              {codeStep
                ? isReset
                  ? "Reset password"
                  : isSignup
                    ? "Verify & create account"
                    : "Verify & sign in"
                : isReset
                  ? "Send reset code"
                  : isSignup
                    ? "Create account"
                    : "Continue"}
            </Button>

            {codeStep && (
              <button
                type="button"
                onClick={backToCredentials}
                className="w-full text-center text-sm text-muted-foreground hover:text-foreground"
              >
                Use a different email
              </button>
            )}
          </form>

          {!codeStep && !isReset && googleEnabled() && (
            <>
              <div className="my-5 flex items-center gap-3">
                <div className="h-px flex-1 bg-border" />
                <span className="text-xs text-muted-foreground">or</span>
                <div className="h-px flex-1 bg-border" />
              </div>
              <div className="flex flex-col items-center gap-2">
                <GoogleSignInButton
                  text={isSignup ? "signup_with" : "signin_with"}
                  disabled={submitting}
                  onCredential={onGoogleCredential}
                />
                {isSignup && (
                  <p className="text-center text-xs text-muted-foreground">
                    Enter your hotel name above first.
                  </p>
                )}
              </div>
            </>
          )}

          {!codeStep &&
            (isReset ? (
              <p className="mt-6 text-center text-sm text-muted-foreground">
                Remembered it?{" "}
                <button
                  type="button"
                  className="font-medium text-foreground hover:underline"
                  onClick={backToLogin}
                >
                  Back to sign in
                </button>
              </p>
            ) : (
              <p className="mt-6 text-center text-sm text-muted-foreground">
                {isSignup ? "Have an account?" : "Don't have an account?"}{" "}
                <button
                  type="button"
                  className="font-medium text-foreground hover:underline"
                  onClick={switchMode}
                >
                  {isSignup ? "Sign in" : "Sign up"}
                </button>
              </p>
            ))}
        </div>

        {/* Product highlights + footer */}
        {!codeStep && !isReset && (
          <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
            {HIGHLIGHTS.map((h) => (
              <span key={h} className="flex items-center gap-1.5">
                <Check className="h-3 w-3 text-muted-foreground/60" />
                {h}
              </span>
            ))}
          </div>
        )}

        <p className="mt-6 text-center text-xs text-muted-foreground">
          © {new Date().getFullYear()} Alojaneo. All rights reserved.
        </p>
      </div>
    </div>
  );
}
