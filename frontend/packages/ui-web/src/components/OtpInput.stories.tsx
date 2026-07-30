import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";

import { OtpInput } from "./OtpInput";

// The one code-entry field: customer sign-in, the technician's start code, the console's two-factor
// and its device passcode. Every story is CONTROLLED — a static value cannot show auto-advance,
// backspace retreat or paste, which is most of what there is to review here.
const meta = {
  title: "UI/OtpInput",
  component: OtpInput,
  tags: ["autodocs"],
  // Required props satisfied once here so each story can be a `render` over the controlled Demo
  // below. These args are never the ones rendered — Demo owns the state, because a static `value`
  // cannot demonstrate auto-advance, backspace retreat or paste.
  args: { value: "", onChange: () => {}, length: 6, label: "Verification code" },
  parameters: {
    docs: {
      description: {
        component:
          "Type, paste a code with spaces in it, and backspace from the middle. `inputMode=numeric` " +
          "plus `autocomplete=one-time-code` are what let a phone offer the code straight from the SMS.",
      },
    },
  },
} satisfies Meta<typeof OtpInput>;

export default meta;
type Story = StoryObj<typeof meta>;

function Demo({
  length = 6,
  initial = "",
  ...rest
}: Partial<React.ComponentProps<typeof OtpInput>> & { initial?: string }) {
  const [code, setCode] = useState(initial);
  return (
    <div className="max-w-sm">
      <OtpInput
        value={code}
        onChange={setCode}
        length={length}
        label="Verification code"
        {...rest}
      />
    </div>
  );
}

/** Sign-in on a phone: six cells filling the width. */
export const Mobile: Story = {
  render: () => <Demo />,
};

/** Wider cells for a desktop dialog, bled 8px either side so six still fit one row. */
export const Desktop: Story = {
  render: () => <Demo size="desktop" />,
};

/** A device passcode, deliberately smaller so it cannot be mistaken for a login code. */
export const Compact: Story = {
  render: () => <Demo size="compact" length={4} masked />,
};

/** A rejected code. Red borders, and the form bumps `focusToken` to return focus to cell one. */
export const Invalid: Story = {
  render: () => <Demo initial="123456" invalid />,
};

/**
 * An EXPIRED code is greyed, not cleared — the digits are dead, not wrong. Clearing them reads as
 * the app losing your input.
 */
export const Expired: Story = {
  render: () => <Demo initial="123456" dimmed disabled />,
};

/** Mid-entry, showing the gapless-prefix invariant: there is never a hole in the row. */
export const PartiallyFilled: Story = {
  render: () => <Demo initial="123" />,
};
