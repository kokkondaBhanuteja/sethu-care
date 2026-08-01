import type { Meta, StoryObj } from "@storybook/react-vite";

import { AspectImage } from "./AspectImage";

// A stable Unsplash CDN photo (never the deprecated source.unsplash.com random redirect), and a
// deliberately-broken URL for the failure path — both must be reviewable without a network call
// succeeding or failing by chance.
const WORKING_SRC =
  "https://images.unsplash.com/photo-1626806787461-102c1bfaaea1?w=480&h=270&q=80&auto=format&fit=crop";
const BROKEN_SRC = "https://images.unsplash.com/does-not-exist-404";

const meta = {
  title: "UI/AspectImage",
  component: AspectImage,
  tags: ["autodocs"],
  args: {
    src: WORKING_SRC,
    alt: "A washing machine in a bright laundry room",
    aspectRatio: 16 / 9,
  },
  parameters: { layout: "padded" },
} satisfies Meta<typeof AspectImage>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Loaded: Story = {
  render: (args) => (
    <div className="w-80">
      <AspectImage {...args} />
    </div>
  ),
};

/** A URL that 404s. The tile stays the reserved size and shows the fallback glyph, never a blank box. */
export const BrokenImage: Story = {
  render: (args) => (
    <div className="w-80">
      <AspectImage {...args} src={BROKEN_SRC} />
    </div>
  ),
};

/** No `src` at all — the catalogue's honest "nothing sourced yet" case, not an error. */
export const NoImage: Story = {
  render: (args) => (
    <div className="w-80">
      <AspectImage alt={args.alt} aspectRatio={args.aspectRatio} />
    </div>
  ),
};

/** A square crop, for a service-detail hero rather than a card thumbnail. */
export const SquareCrop: Story = {
  render: (args) => (
    <div className="w-64">
      <AspectImage {...args} aspectRatio={1} />
    </div>
  ),
};
