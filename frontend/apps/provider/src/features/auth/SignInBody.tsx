import type { ApiError } from "@sethu/api-client";

import { CodeStep } from "./CodeStep";
import { PhoneStep } from "./PhoneStep";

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
 * Sign-in, both steps — PROPS ONLY. Mirrors apps/customer/src/features/auth/SignInBody.tsx, split
 * across PhoneStep/CodeStep rather than one file so each step stays comfortably under the 150-line
 * cap (the customer version, single-file, already runs over it).
 *
 * Two steps rather than one form: asking for a code before one has been sent is a field a
 * technician cannot fill.
 */
export function SignInBody(props: SignInBodyProps) {
  return props.step === "phone" ? <PhoneStep {...props} /> : <CodeStep {...props} />;
}
