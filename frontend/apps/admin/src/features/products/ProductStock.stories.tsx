import type { Meta, StoryObj } from "@storybook/react-vite";

import { ProductStock } from "./ProductStock";
import type { StockUnit } from "./products.types";

// Receiving serial-numbered stock — the one write in this feature that matters most once checkout
// ships (features/products/CLAUDE.md). Unstoried before this Storybook setup existed.

const MIXED_UNITS: readonly StockUnit[] = [
  {
    id: "unit-1",
    serialNumber: "WPFC7-000123",
    sold: false,
    ownerUserId: null,
    soldAt: null,
    warrantyExpiresAt: null,
  },
  {
    id: "unit-2",
    serialNumber: "WPFC7-000124",
    sold: true,
    ownerUserId: "usr_9f2a",
    soldAt: "2026-07-18T10:22:00Z",
    warrantyExpiresAt: "2028-07-18T10:22:00Z",
  },
  {
    id: "unit-3",
    serialNumber: "WPFC7-000125",
    sold: false,
    ownerUserId: null,
    soldAt: null,
    warrantyExpiresAt: null,
  },
];

const meta = {
  title: "Products/ProductStock",
  component: ProductStock,
  parameters: { layout: "padded" },
  args: {
    units: [],
    isReceiving: false,
    onReceive: () => {},
  },
} satisfies Meta<typeof ProductStock>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A brand-new product: no units received yet. */
export const Empty: Story = {};

/** A mix of available and sold units — `Pill` carries "sold"/"available" as text, never colour alone. */
export const WithUnits: Story = {
  args: { units: MIXED_UNITS },
};

/** The receive-stock request in flight. */
export const Receiving: Story = {
  args: { units: MIXED_UNITS, isReceiving: true },
};
