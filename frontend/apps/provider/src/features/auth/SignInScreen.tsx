import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { useMutation } from "@tanstack/react-query";
import { normalizeError, type ApiError } from "@sethu/api-client";
import { tapFeedback } from "@sethu/core";
import { useTranslation } from "@sethu/i18n";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { PROVIDER_ROUTES } from "../../routes/routes.constants";
import { useIsOnline } from "../../lib/useIsOnline";
import { SignInBody, type SignInStep } from "./SignInBody";
import { sendLoginCode, verifyLoginCode } from "./auth.api";
import { OTP_LENGTH } from "./auth.phone";
import { useSession } from "./session.store";

/** Matches the backend's own OTP request throttle closely enough to explain the wait. */
const RESEND_COOLDOWN_SECONDS = 30;

/**
 * Phone → OTP → session. Mirrors apps/customer/src/features/auth/SignInScreen.tsx.
 *
 * WHERE IT SENDS THEM AFTERWARDS IS THE POINT. RequireSession bounces with `state.from`, and this
 * screen returns the technician there — otherwise a 401 mid-job drops them on "today" instead of
 * back where they were.
 */
export function SignInScreen() {
  const { t } = useTranslation("provider");
  const { t: tCommon } = useTranslation("common");
  const navigate = useNavigate();
  const location = useLocation();
  const signIn = useSession((state) => state.signIn);
  const isOnline = useIsOnline();

  const [step, setStep] = useState<SignInStep>("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<ApiError | null>(null);
  const [devCode, setDevCode] = useState<string | undefined>(undefined);
  const [resendIn, setResendIn] = useState(0);

  // Where the guard wanted to go. Falling back to "today" rather than trusting an arbitrary value:
  // this comes from router state, and blindly navigating to whatever it holds is an open redirect.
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
      setDevCode(import.meta.env.DEV ? result.devCode : undefined);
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
      // Persist BEFORE navigating. Navigating first races RequireSession on the destination route,
      // which would read a session that has not been written yet and bounce the technician straight
      // back here.
      await signIn(session);
      // One of the three moments that earns a haptic (@sethu/core's src/native/haptics.ts) — an
      // accepted code is the one confirmation a technician gets that this device is now signed in.
      void tapFeedback("success");
      void navigate(intended, { replace: true });
    },
    onError: (thrown) => {
      setError(normalizeError(thrown, ""));
      // Clear the digits so the next attempt starts from an empty row rather than making the
      // technician delete six characters first.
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
          // No back affordance on the phone step: sign-in is the front door of this app, and there
          // is no anonymous browsing behind it to return to (unlike the customer app's catalog).
          showBack={step === "code"}
          backLabel={tCommon("actions.back")}
          onBack={handleChangeNumber}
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
        isOnline={isOnline}
      />
    </MobileShell>
  );
}

/**
 * Read the post-sign-in destination out of router state.
 *
 * Only accepts an in-app absolute path. `state` is attacker-influenceable in principle (a crafted
 * link that pushes history state), and navigating to whatever it contains is how a sign-in screen
 * becomes an open redirect — "//evil.example" is a protocol-relative URL, not a route.
 */
function readIntendedRoute(state: unknown): string {
  if (typeof state !== "object" || state === null) return PROVIDER_ROUTES.today;
  const from = (state as { from?: unknown }).from;
  if (typeof from !== "string") return PROVIDER_ROUTES.today;
  if (!from.startsWith("/") || from.startsWith("//")) return PROVIDER_ROUTES.today;
  return from;
}
