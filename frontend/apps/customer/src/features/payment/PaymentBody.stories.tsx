import type { Meta, StoryObj } from "@storybook/react-vite";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { PaymentBody } from "./PaymentBody";

const meta = {
  title: "Payment/PaymentBody",
  component: PaymentBody,
  parameters: { layout: "centered" },
  args: {
    payment: {
      // The server's REAL shape: a bare decimal with no symbol. The fixture said "₹599" until the
      // end-to-end walkthrough showed what actually comes back.
      amount: "599.00",
      reference: "SC-PAY-88213-QK",
      isPaid: false,
      upiLink: "upi://pay?pa=sethucare@upi&pn=SETHU-CARE&am=599",
    },
    canOpenUpi: true,
  },
} satisfies Meta<typeof PaymentBody>;

export default meta;
type Story = StoryObj<typeof meta>;

function Framed({ children }: { children: React.ReactNode }) {
  return (
    <MobileShell appBar={<AppBar title="Payment" showBack backLabel="Back" onBack={() => {}} />}>
      {children}
    </MobileShell>
  );
}

/** On a phone: the UPI button can actually resolve to an app, so it is offered. */
export const OnPhone: Story = {
  render: (args) => (
    <Framed>
      <PaymentBody {...args} />
    </Framed>
  ),
};

/**
 * On desktop: `upi://` resolves to NOTHING, so the button is absent and a line explains what to do
 * instead. A Pay button here would be a control that silently does nothing.
 */
export const OnDesktop: Story = {
  render: (args) => (
    <Framed>
      <PaymentBody {...args} canOpenUpi={false} />
    </Framed>
  ),
};

export const AlreadyPaid: Story = {
  render: (args) => (
    <Framed>
      <PaymentBody {...args} payment={{ ...args.payment, isPaid: true }} />
    </Framed>
  ),
};

/** A long reference, proving it wraps rather than overflowing — it has to stay readable to dictate. */
export const LongReference: Story = {
  render: (args) => (
    <Framed>
      <PaymentBody
        {...args}
        payment={{ ...args.payment, reference: "SC-PAY-88213-QK-2026-07-30-BLR-0042198" }}
      />
    </Framed>
  ),
};

/** No UPI link configured: only the reference path remains, which is why it is the primary affordance. */
export const WithoutUpiLink: Story = {
  render: (args) => (
    <Framed>
      <PaymentBody {...args} payment={{ ...args.payment, upiLink: "" }} />
    </Framed>
  ),
};
