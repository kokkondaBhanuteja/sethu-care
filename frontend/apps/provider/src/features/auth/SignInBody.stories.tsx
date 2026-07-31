import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { API_ERROR_CODES, apiError } from "@sethu/api-client";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { SignInBody } from "./SignInBody";
import { OTP_LENGTH } from "./auth.phone";

// The technician's front door — there is no anonymous browsing before it, so every failure here
// costs a login. Switch the toolbar to हिन्दी/తెలుగు: the `provider` namespace ships English
// placeholders for hi/te (recorded exception, mirrors the `live` namespace) — see packages/i18n's
// CLAUDE.md.
const meta = {
  title: "Auth/SignInBody",
  component: SignInBody,
  parameters: { layout: "centered" },
  args: {
    step: "phone",
    phone: "",
    onPhoneChange: () => {},
    code: "",
    onCodeChange: () => {},
    onSendCode: () => {},
    onVerify: () => {},
    onChangeNumber: () => {},
    isBusy: false,
    error: null,
    resendIn: 0,
    onResend: () => {},
    isOnline: true,
  },
} satisfies Meta<typeof SignInBody>;

export default meta;
type Story = StoryObj<typeof meta>;

function Framed({ children }: { children: React.ReactNode }) {
  return <MobileShell appBar={<AppBar title="Sign in" showBack={false} />}>{children}</MobileShell>;
}

/** Phone entry, empty. The +91 prefix is shown and fixed — not a field to get wrong. */
export const PhoneEmpty: Story = {
  render: (args) => (
    <Framed>
      <SignInBody {...args} />
    </Framed>
  ),
};

/**
 * Phone entry, an invalid full number. The message appears only once ten digits are in —
 * validating on the first keystroke marks the field red while someone is still typing.
 */
export const PhoneInvalid: Story = {
  render: (args) => (
    <Framed>
      <SignInBody {...args} phone="1234567890" />
    </Framed>
  ),
};

/**
 * No network. Sending a code needs a round trip that cannot succeed offline, so the button is
 * disabled and this says so up front rather than failing after the fact — mirrors
 * apps/admin/src/features/auth/LoginScreen.tsx's offline treatment of its own login form.
 */
export const PhoneOffline: Story = {
  render: (args) => (
    <Framed>
      <SignInBody {...args} phone="9876543210" isOnline={false} />
    </Framed>
  ),
};

/** OTP entry, just arrived. Six cells, numeric keypad, SMS autofill via autocomplete=one-time-code. */
export const CodeEmpty: Story = {
  render: (args) => {
    const [code, setCode] = useState("");
    return (
      <Framed>
        <SignInBody {...args} step="code" phone="9876543210" code={code} onCodeChange={setCode} />
      </Framed>
    );
  },
};

/**
 * An invalid code. The cells go red and the screen clears them, so the next attempt starts from an
 * empty row instead of making the technician delete six characters first.
 */
export const CodeInvalid: Story = {
  render: (args) => (
    <Framed>
      <SignInBody
        {...args}
        step="code"
        phone="9876543210"
        error={apiError(API_ERROR_CODES.unauthorized, "Unauthorized", { status: 401 })}
      />
    </Framed>
  ),
};

/**
 * The backend's OTP throttle. Named explicitly ("too many attempts, try again later") rather than
 * falling into the generic ErrorState sentence — a technician mid-job needs to know to wait, not
 * that something is broken.
 */
export const CodeRateLimited: Story = {
  render: (args) => (
    <Framed>
      <SignInBody
        {...args}
        step="code"
        phone="9876543210"
        error={apiError(API_ERROR_CODES.rateLimited, "Too Many Requests", { status: 429 })}
      />
    </Framed>
  ),
};

/** Submitting. Everything is disabled so a double tap cannot fire a second verify. */
export const CodeSubmitting: Story = {
  render: (args) => (
    <Framed>
      <SignInBody {...args} step="code" phone="9876543210" code={"1".repeat(OTP_LENGTH)} isBusy />
    </Framed>
  ),
};

/** Dev builds only: the server echoes the code when SETHU_DEV_OTP=true, so a local run needs no SMS. */
export const CodeWithDevEcho: Story = {
  render: (args) => (
    <Framed>
      <SignInBody {...args} step="code" phone="9876543210" devCode="482915" />
    </Framed>
  ),
};
