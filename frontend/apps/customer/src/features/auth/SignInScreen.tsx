import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { useMutation } from "@tanstack/react-query";
import { normalizeError, type ApiError } from "@sethu/api-client";
import { useSession } from "@sethu/core";
import { useTranslation } from "@sethu/i18n";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { ROUTES } from "../../routes/routes.constants";
import { SignInBody, type SignInStep } from "./SignInBody";
import { sendLoginCode, verifyLoginCode } from "./auth.api";
import { OTP_LENGTH } from "./auth.phone";
import { env } from "../../lib/env";

/** Matches the backend's own OTP request throttle closely enough to explain the wait. */
const RESEND_COOLDOWN_SECONDS = 30;

/**
 * Phone → OTP → session.
 *
 * WHERE IT SENDS THEM AFTERWARDS IS THE POINT. RequireAuth bounces with `state.from`, and this screen
 * returns the customer there. Dropping them on the home screen instead means finding the service
 * again — which is exactly where a first booking gets abandoned.
 */
export function SignInScreen() {
  const { t } = useTranslation("auth");
  const { t: tCommon } = useTranslation("common");
  const navigate = useNavigate();
  const location = useLocation();
  const signIn = useSession((state) => state.signIn);

  const [step, setStep] = useState<SignInStep>("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [devCode, setDevCode] = useState<string | undefined>(undefined);
  const [resendIn, setResendIn] = useState(0);

  // Where the guard wanted to go. Falling back to home rather than trusting an arbitrary value: this
  // comes from router state, and blindly navigating to whatever it holds is an open redirect.
  const intended = readIntendedRoute(location.state);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  const request = useMutation({
    mutationFn: () => sendLoginCode(phone),
    onSuccess: (result) => {
      setError(null);
      setCode("");
      setStep("code");
      setResendIn(RESEND_COOLDOWN_SECONDS);
      // Only ever shown in a dev build, and the server only sends it when SETHU_DEV_OTP is on.
      setDevCode(env.isDev ? result.devCode : undefined);
    },
    onError: (thrown) => setError(normalizeError(thrown, t("signIn.sendFailed"))),
  });

  const verify = useMutation({
    mutationFn: () => verifyLoginCode(phone, code),
    onSuccess: async (session) => {
      if (!session) {
        setError(normalizeError(null, t("signIn.sendFailed")));
        return;
      }
      // Persist BEFORE navigating. Navigating first races the guard on the destination route, which
      // would read a session that has not been written yet and bounce the customer straight back here.
      await signIn(session.token, session.user);
      void navigate(intended, { replace: true });
    },
    onError: (thrown) => {
      setError(normalizeError(thrown, ""));
      // Clear the digits so the next attempt starts from an empty row rather than making the customer
      // delete six characters first.
      setCode("");
    },
  });

  const handleChangeNumber = useCallback(() => {
    setStep("phone");
    setCode("");
    setError(null);
    setDevCode(undefined);
  }, []);

  return (
    <MobileShell
      appBar={
        <AppBar
          title={t("signIn.title")}
          showBack
          backLabel={tCommon("actions.back")}
          // Back from the code step returns to the phone step, not out of sign-in — the customer's
          // intent is to fix the number, and leaving would discard the code they are waiting for.
          // AppBar no longer falls back to browser history on its own (it must not own navigation),
          // so the phone-step case supplies that fallback explicitly.
          onBack={step === "code" ? handleChangeNumber : () => void navigate(-1)}
        />
      }
    >
      <SignInBody
        step={step}
        phone={phone}
        onPhoneChange={setPhone}
        code={code}
        onCodeChange={setCode}
        onSendCode={() => request.mutate()}
        onVerify={() => {
          if (code.length === OTP_LENGTH) verify.mutate();
        }}
        onChangeNumber={handleChangeNumber}
        isBusy={request.isPending || verify.isPending}
        error={error}
        devCode={devCode}
        resendIn={resendIn}
        onResend={() => request.mutate()}
      />
    </MobileShell>
  );
}

/**
 * Read the post-sign-in destination out of router state.
 *
 * Only accepts an in-app absolute path. `state` is attacker-influenceable in principle (a crafted link
 * that pushes history state), and navigating to whatever it contains is how a sign-in screen becomes an
 * open redirect — "//evil.example" is a protocol-relative URL, not a route.
 */
function readIntendedRoute(state: unknown): string {
  if (typeof state !== "object" || state === null) return ROUTES.home;
  const from = (state as { from?: unknown }).from;
  if (typeof from !== "string") return ROUTES.home;
  if (!from.startsWith("/") || from.startsWith("//")) return ROUTES.home;
  return from;
}
