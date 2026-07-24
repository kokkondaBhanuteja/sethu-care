import type { Meta, StoryObj } from "@storybook/react-vite";

import { Sparkline } from "./Sparkline";

// A minimal trend line for KPI tiles: normalised to its own range, stretched to the container,
// tinted by tone. It answers "which way is this moving?", not "what exactly is it?".
const meta = {
  title: "UI/Sparkline",
  component: Sparkline,
  tags: ["autodocs"],
  args: { values: [8, 12, 9, 14, 13, 18, 22], label: "Bookings, last 7 days" },
} satisfies Meta<typeof Sparkline>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: (args) => (
    <div className="w-48">
      <Sparkline {...args} />
    </div>
  ),
};

export const Tones: Story = {
  render: () => (
    <div className="flex w-48 flex-col gap-4">
      <Sparkline values={[8, 12, 9, 14, 13, 18, 22]} label="Rising" tone="success" />
      <Sparkline values={[22, 18, 19, 14, 15, 10, 8]} label="Falling" tone="danger" />
      <Sparkline values={[12, 13, 12, 14, 13, 12, 13]} label="Flat" tone="muted" />
    </div>
  ),
};

// Fewer than two points has no trend and renders nothing rather than a misleading dot or bar.
export const TooFewPoints: Story = {
  render: () => (
    <div className="w-48">
      <Sparkline values={[12]} label="Single point" />
    </div>
  ),
};
