import type { ApiError } from "@sethu/api-client";
import { useTranslation } from "@sethu/i18n";
import { Button, Input, Label, OtpInput } from "@sethu/ui-web";

import { ErrorState } from "../../components/states/ErrorState";
import { OTP_LENGTH, PHONE_LENGTH, formatForDisplay, isValidPhone } from "./auth.phone";

export type SignInStep = "phone" | "code";

export interface SignInBodyProps {
  step: SignInStep;
  phone: string;
  onPhoneChange: (next: string) => void;
  code: string;
  onCodeChange: (next: string) => void;
  onSendCode: () => void;
  onVerify: () => void;
  onChangeNumber: () => void;
  isBusy: boolean;
  /** Set when the last attempt failed. Rendered by code, never by message. */
  error: ApiError | null;
  /** Dev-only: the code echoed by the server so a local run needs no SMS. */
  devCode?: string | undefined;
  /** Seconds until resend is allowed; 0 means it is available now. */
  resendIn: number;
  onResend: () => void;
}

/**
 * Sign-in, both steps — PROPS ONLY.
 *
 * Two steps rather than one screen with both fields: asking for a code before one has been sent is a
 * field a customer cannot fill, and the phone step is where most of them will abandon if it looks like
 * work.
 */
export function SignInBody(props: SignInBodyProps) {
  return props.step === "phone" ? <PhoneStep {...props} /> : <CodeStep {...props} />;
}

function PhoneStep({ phone, onPhoneChange, onSendCode, isBusy, error }: SignInBodyProps) {
  const { t } = useTranslation("auth");
  const canSubmit = isValidPhone(phone) && !isBusy;
  // Only complain once they have typed a full number. Validating on the first keystroke marks the
  // field red while someone is still typing it, which reads as being told off.
  const showInvalid = phone.length >= PHONE_LENGTH && !isValidPhone(phone);

  return (
    <form
      className="flex flex-col gap-4 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (canSubmit) onSendCode();
      }}
    >
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold text-ink">{t("signIn.title")}</h1>
        <p className="text-sm text-muted">{t("signIn.subtitle")}</p>
      </header>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="phone">{t("signIn.phoneLabel")}</Label>
        <div className="flex items-center gap-2">
          {/* The country code is fixed, shown, and NOT editable — every customer is in India, and an
              editable prefix is a field to get wrong. */}
          <span className="flex h-12 shrink-0 items-center rounded-md border border-border bg-inset px-3 text-base text-muted">
            +91
          </span>
          <Input
            id="phone"
            className="h-12 flex-1 text-base"
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            maxLength={PHONE_LENGTH}
            value={phone}
            invalid={showInvalid}
            onChange={(event) => onPhoneChange(event.target.value.replace(/\D/g, ""))}
          />
        </div>
        {showInvalid ? <p className="text-sm text-danger-fg">{t("signIn.invalidPhone")}</p> : null}
      </div>

      {error ? <ErrorState error={error} /> : null}

      <Button type="submit" className="h-12 w-full" disabled={!canSubmit}>
        {t("signIn.sendOtp")}
      </Button>
    </form>
  );
}

function CodeStep({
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
  const { t } = useTranslation("auth");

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
        // Auto-submits on the last digit. Asking someone to type six digits and then reach for a button
        // is one tap more than the code already proved they meant it.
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

      {error ? <ErrorState error={error} /> : null}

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
          {/* Resend is disabled, not hidden, while the cooldown runs — a vanished button reads as the
              app having lost the option, and the countdown is the explanation. */}
          <Button variant="ghost" onClick={onResend} disabled={resendIn > 0 || isBusy}>
            {resendIn > 0 ? t("otp.resendIn", { seconds: resendIn }) : t("otp.resend")}
          </Button>
        </div>
      </div>
    </div>
  );
}
