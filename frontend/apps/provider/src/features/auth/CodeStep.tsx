import { API_ERROR_CODES } from "@sethu/api-client";
import { useTranslation } from "@sethu/i18n";
import { Button, OtpInput } from "@sethu/ui-web";

import { ErrorState } from "../../components/states/ErrorState";
import type { SignInBodyProps } from "./SignInBody";
import { OTP_LENGTH, formatForDisplay } from "./auth.phone";

/** The code-entry step of sign-in. See SignInBody.tsx for why this is a separate file. */
export function CodeStep({
  phone,
  code,
  onCodeChange,
  onVerify,
  onChangeNumber,
  isBusy,
  error,
  devCode,
  resendIn,
  onResend,
}: SignInBodyProps) {
  const { t } = useTranslation("provider");
  // Rate-limiting names the backend's OTP throttle explicitly, rather than falling into the generic
  // ErrorState sentence — a technician mid-job needs to know "wait a bit", not "something went wrong".
  const isRateLimited = error?.code === API_ERROR_CODES.rateLimited;

  return (
    <div className="flex flex-col gap-4 p-4">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-ink">{t("otp.title")}</h1>
        <p className="text-sm text-muted">
          {t("otp.subtitle", { phone: formatForDisplay(phone) })}
        </p>
      </header>

      <OtpInput
        value={code}
        onChange={onCodeChange}
        // Auto-submits on the last digit. Asking someone to type six digits and then reach for a
        // button is one tap more than the code already proved they meant it.
        onComplete={onVerify}
        length={OTP_LENGTH}
        label={t("otp.title")}
        invalid={error !== null}
        disabled={isBusy}
      />

      {devCode ? (
        // Dev only — the server echoes the code when SETHU_DEV_OTP=true so a local run needs no SMS
        // provider. It is absent in every real deployment, so this cannot leak a production code.
        <p className="rounded-md bg-inset px-3 py-2 text-sm text-muted">dev code: {devCode}</p>
      ) : null}

      {isRateLimited ? (
        <p role="alert" className="text-sm text-danger-fg">
          {t("signIn.rateLimited")}
        </p>
      ) : error ? (
        <ErrorState error={error} />
      ) : null}

      <div className="flex flex-col gap-2">
        <Button
          className="h-12 w-full"
          disabled={code.length < OTP_LENGTH || isBusy}
          onClick={onVerify}
        >
          {t("signIn.title")}
        </Button>

        <div className="flex items-center justify-between">
          <Button variant="ghost" onClick={onChangeNumber} disabled={isBusy}>
            {t("otp.changeNumber")}
          </Button>
          {/* Resend is disabled, not hidden, while the cooldown runs — a vanished button reads as
              the app having lost the option, and the countdown is the explanation. */}
          <Button variant="ghost" onClick={onResend} disabled={resendIn > 0 || isBusy}>
            {resendIn > 0 ? t("otp.resendIn", { seconds: resendIn }) : t("otp.resend")}
          </Button>
        </div>
      </div>
    </div>
  );
}
