import { useCallback, useState } from "react";
import { useBackButton } from "@sethu/core";
import { useTranslation } from "@sethu/i18n";
import { Button, OtpInput, Sheet, SheetContent, SheetHeader, SheetTitle } from "@sethu/ui-web";

const OTP_LENGTH = 6;

export type OtpPurpose = "VERIFY_START" | "VERIFY_COMPLETION";

export interface OtpSheetProps {
  purpose: OtpPurpose | null;
  onClose: () => void;
  onSubmit: (purpose: OtpPurpose, code: string) => void;
  isBusy: boolean;
  /** True when the last code was rejected — the cells go red and clear. */
  invalid: boolean;
}

/**
 * The technician's OTP fallback.
 *
 * WHY THIS EXISTS AT ALL. The customer normally attests in their own app, and that is the better
 * evidence — a tap from an authenticated session beats a code read aloud to the other party. But the
 * OTP path is deliberately kept for the customer who CANNOT attest: no app, a dead battery, a phone
 * they left inside. Without this screen those jobs are simply stuck, because the backend requires a
 * code from anyone who is not the customer.
 *
 * The technician asks the customer for the code that was texted to them. That is the whole ritual, and
 * it is why the hint says "ask the customer" rather than anything about entering a code — the failure
 * mode to avoid is a technician who thinks the code is theirs to find.
 */
export function OtpSheet({ purpose, onClose, onSubmit, isBusy, invalid }: OtpSheetProps) {
  const { t } = useTranslation("jobs");
  const [code, setCode] = useState("");

  const isStart = purpose === "VERIFY_START";

  const close = useCallback(() => {
    setCode("");
    onClose();
  }, [onClose]);

  // Android's back button closes this sheet instead of exiting the app — the exact scenario the
  // brief calls out (a technician mid-job taps back to dismiss the code entry, not to leave). Pushed
  // unconditionally (the sheet is always mounted; only ITS OPEN STATE changes) and declines (returns
  // false) while closed, so a press falls through to whatever is under this screen — see
  // @sethu/core's src/native/useBackButton.ts.
  useBackButton(
    useCallback(() => {
      if (purpose === null) return false;
      close();
      return true;
    }, [purpose, close]),
  );

  return (
    <Sheet
      open={purpose !== null}
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <SheetContent side="bottom" className="rounded-t-card" enableDragDismiss>
        <SheetHeader>
          <SheetTitle>{isStart ? t("otp.startTitle") : t("otp.completionTitle")}</SheetTitle>
        </SheetHeader>

        <div className="flex flex-col gap-4 pt-2">
          {/* The hint names where the code comes from. A technician who goes looking for it in their
              own app will not find one — it was sent to the customer. */}
          <p className="text-sm text-muted">{t("otp.startHint")}</p>

          <OtpInput
            value={code}
            onChange={setCode}
            onComplete={(entered) => purpose && onSubmit(purpose, entered)}
            length={OTP_LENGTH}
            label={t("otp.codeLabel")}
            invalid={invalid}
            disabled={isBusy}
          />

          <Button
            className="h-12 w-full"
            disabled={code.length < OTP_LENGTH || isBusy}
            onClick={() => purpose && onSubmit(purpose, code)}
          >
            {isStart ? t("otp.verifyStart") : t("otp.verifyComplete")}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
