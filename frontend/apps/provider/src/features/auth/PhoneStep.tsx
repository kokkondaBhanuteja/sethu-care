import { useTranslation } from "@sethu/i18n";
import { Button, Input, Label } from "@sethu/ui-web";

import { ErrorState } from "../../components/states/ErrorState";
import type { SignInBodyProps } from "./SignInBody";
import { PHONE_LENGTH, isValidPhone } from "./auth.phone";

/** The phone-entry step of sign-in. See SignInBody.tsx for why this is a separate file. */
export function PhoneStep({
  phone,
  onPhoneChange,
  onSendCode,
  isBusy,
  error,
  isOnline,
}: SignInBodyProps) {
  const { t } = useTranslation("provider");
  const { t: tCommon } = useTranslation("common");
  const canSubmit = isValidPhone(phone) && !isBusy && isOnline;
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
          {/* The country code is fixed, shown, and NOT editable — every technician on this backend
              is in India, and an editable prefix is a field to get wrong. */}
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

      {/* Checked before the generic error path: there is no request in flight yet to have failed,
          so ErrorState's network copy would never apply here without this. */}
      {!isOnline ? (
        <p role="status" className="text-sm text-danger-fg">
          {tCommon("offline.banner")}
        </p>
      ) : error ? (
        <ErrorState error={error} />
      ) : null}

      <Button type="submit" className="h-12 w-full" disabled={!canSubmit}>
        {t("signIn.sendOtp")}
      </Button>
    </form>
  );
}
