import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { API_ERROR_CODES, apiError } from "@sethu/api-client";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { SignInBody } from "./SignInBody";
import { OTP_LENGTH } from "./auth.phone";

// The screen between browsing and booking, so every failure here costs a booking. Switch the toolbar
// to हिन्दी: this namespace has REAL translations, not placeholders, so every string must change.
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
  },
} satisfies Meta<typeof SignInBody>;

export default meta;
type Story = StoryObj<typeof meta>;

function Framed({ children }: { children: React.ReactNode }) {
  return (
    <MobileShell appBar={<AppBar title="Sign in" showBack backLabel="Back" onBack={() => {}} />}>
      {children}
    </MobileShell>
  );
}

/** Empty phone step. The +91 prefix is shown and fixed — not a field to get wrong. */
export const PhoneEmpty: Story = {
  render: (args) => (
    <Framed>
      <SignInBody {...args} />
    </Framed>
  ),
};

/** Type into it: Send stays disabled until ten digits starting 6-9. */
export const PhoneTyping: Story = {
  render: (args) => {
    const [phone, setPhone] = useState("98765");
    return (
      <Framed>
        <SignInBody {...args} phone={phone} onPhoneChange={setPhone} />
      </Framed>
    );
  },
};

/**
 * An invalid full number. The message appears only once ten digits are in — validating on the first
 * keystroke marks the field red while someone is still typing, which reads as being told off.
 */
export const PhoneInvalid: Story = {
  render: (args) => (
    <Framed>
      <SignInBody {...args} phone="1234567890" />
    </Framed>
  ),
};

/** The send failed. Copy comes from the error CODE, never from the server's English statusText. */
export const PhoneSendFailed: Story = {
  render: (args) => (
    <Framed>
      <SignInBody
        {...args}
        phone="9876543210"
        error={apiError(API_ERROR_CODES.network, "Failed to fetch")}
      />
    </Framed>
  ),
};

/** The code step. Six cells, numeric keypad, and SMS autofill via autocomplete=one-time-code. */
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

/** Mid-entry, with the resend cooldown running. Resend is disabled, not hidden — the countdown explains why. */
export const CodeCoolingDown: Story = {
  render: (args) => (
    <Framed>
      <SignInBody {...args} step="code" phone="9876543210" code="123" resendIn={24} />
    </Framed>
  ),
};

/**
 * A rejected code. The cells go red and the screen clears them, so the next attempt starts from an
 * empty row instead of making the customer delete six characters first.
 */
export const CodeRejected: Story = {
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

/** Verifying. Everything is disabled so a double tap cannot fire a second verify. */
export const CodeVerifying: Story = {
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
