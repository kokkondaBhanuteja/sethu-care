import type { Meta, StoryObj } from "@storybook/react-vite";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { OrderPaymentBody } from "./OrderPaymentBody";
import { hostedLinkPayment, paidPayment, pendingPayment } from "./cart.fixtures";

const meta = {
  title: "Cart/OrderPaymentBody",
  component: OrderPaymentBody,
  parameters: { layout: "centered" },
  args: {
    payment: pendingPayment,
    canOpenUpi: true,
  },
} satisfies Meta<typeof OrderPaymentBody>;

export default meta;
type Story = StoryObj<typeof meta>;

function Framed({ children }: { children: React.ReactNode }) {
  return (
    <MobileShell appBar={<AppBar title="Payment" showBack backLabel="Back" />}>
      {children}
    </MobileShell>
  );
}

/** A UPI intent, on a touch platform where it can resolve to an app. */
export const PendingUpi: Story = {
  render: (args) => (
    <Framed>
      <OrderPaymentBody {...args} />
    </Framed>
  ),
};

/** Desktop web: a `upi://` link cannot resolve, so only the reference-copy path is offered. */
export const PendingUpiOnDesktop: Story = {
  render: (args) => (
    <Framed>
      <OrderPaymentBody {...args} canOpenUpi={false} />
    </Framed>
  ),
};

/** Razorpay configured: a hosted `https://` link, which opens everywhere including desktop web. */
export const PendingHostedLink: Story = {
  render: (args) => (
    <Framed>
      <OrderPaymentBody {...args} payment={hostedLinkPayment} canOpenUpi={false} />
    </Framed>
  ),
};

/** Once captured: no link to show, nothing left to collect. */
export const Paid: Story = {
  render: (args) => (
    <Framed>
      <OrderPaymentBody {...args} payment={paidPayment} />
    </Framed>
  ),
};
