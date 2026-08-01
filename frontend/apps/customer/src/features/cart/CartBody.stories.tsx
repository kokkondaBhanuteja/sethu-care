import type { Meta, StoryObj } from "@storybook/react-vite";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { CartBody } from "./CartBody";
import { cartLines, noImageCartLine, singleCartLine } from "./cart.fixtures";

const meta = {
  title: "Cart/CartBody",
  component: CartBody,
  parameters: { layout: "centered" },
  args: {
    lines: cartLines,
    onIncrement: () => {},
    onDecrement: () => {},
    onRemove: () => {},
  },
} satisfies Meta<typeof CartBody>;

export default meta;
type Story = StoryObj<typeof meta>;

function Framed({ children }: { children: React.ReactNode }) {
  return (
    <MobileShell appBar={<AppBar title="Cart" showBack backLabel="Back" />}>{children}</MobileShell>
  );
}

/** Two lines, one with a quantity greater than one. */
export const Loaded: Story = {
  render: (args) => (
    <Framed>
      <CartBody {...args} />
    </Framed>
  ),
};

/** One line — no second card competing for attention. */
export const SingleLine: Story = {
  render: (args) => (
    <Framed>
      <CartBody {...args} lines={singleCartLine} />
    </Framed>
  ),
};

/** A line with no photo — AspectImage's tinted placeholder, never a blank thumbnail. */
export const MissingPhoto: Story = {
  render: (args) => (
    <Framed>
      <CartBody {...args} lines={[noImageCartLine]} />
    </Framed>
  ),
};

/** The same list at a desktop breakpoint. */
export const Desktop: Story = {
  parameters: { frame: { width: 1280, height: 900 } },
  render: (args) => (
    <Framed>
      <CartBody {...args} />
    </Framed>
  ),
};
