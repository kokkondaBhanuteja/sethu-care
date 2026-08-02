import type { Meta, StoryObj } from "@storybook/react-vite";

import { RevokeSubscriptionDialog } from "./RevokeSubscriptionDialog";

// The quiet subscription's revoke instrument — destructive-by-design (spec: a warning banner, a
// REQUIRED substantive note, no undo window). Another surface nobody had visually reviewed before
// this Storybook setup existed — see apps/admin/CLAUDE.md.
const meta = {
  title: "Customers/RevokeSubscriptionDialog",
  component: RevokeSubscriptionDialog,
  parameters: { layout: "fullscreen" },
  args: {
    isOpen: true,
    isPending: false,
    onDismiss: () => {},
    onSubmit: async () => true,
  },
} satisfies Meta<typeof RevokeSubscriptionDialog>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The warning banner and the empty required note — Revoke starts disabled, on purpose: this is a
 *  DELIBERATE action floor, mirroring providerops' rejection-note minimum. */
export const Default: Story = {};

/** The submit round trip in flight, after step-up already cleared — both buttons inert. */
export const Pending: Story = {
  args: { isPending: true },
};
