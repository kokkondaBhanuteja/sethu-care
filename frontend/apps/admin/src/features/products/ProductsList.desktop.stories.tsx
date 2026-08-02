import type { Meta, StoryObj } from "@storybook/react-vite";

import { ProductsListDesktop } from "./ProductsList.desktop";

// Unlike this feature's other stories, ProductsListDesktop owns its own data (useProducts) rather
// than taking props — storied anyway, deliberately, because `env.useMocks` defaults to true with no
// VITE_USE_MOCKS set (see lib/env.ts), which is exactly Storybook's environment: this renders the
// real component against `products.mock.ts`'s in-memory catalogue, not a faked transport. The
// QueryClientProvider + MemoryRouter decorators in .storybook/preview.tsx are what make that
// possible with no further setup here. Products is desktop-only by product rule (see this feature's
// CLAUDE.md), so there is no `.mobile` counterpart story: a phone deep link never reaches this shell.
const meta = {
  title: "Products/ProductsListDesktop",
  component: ProductsListDesktop,
  parameters: { layout: "fullscreen" },
} satisfies Meta<typeof ProductsListDesktop>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The seeded mock catalogue: a sellable product with stock, and a draft with no image yet. */
export const Default: Story = {};
