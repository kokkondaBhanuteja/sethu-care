import type { Meta, StoryObj } from "@storybook/react-vite";
import { API_ERROR_CODES, apiError } from "@sethu/api-client";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { ErrorState } from "../../components/states/ErrorState";
import { DesktopNav } from "../../layouts/DesktopNav";
import { TabBar } from "../../layouts/TabBar";
import { StoreBody } from "./StoreBody";
import { StoreEmpty } from "./StoreEmpty";
import { StoreSkeleton } from "./StoreSkeleton";
import {
  longDescriptionProduct,
  noImageProduct,
  sellableProducts,
  singleProduct,
} from "./store.fixtures";

// All four data states, every one from a fixture and none needing a transport. Switch the toolbar
// to हिन्दी or తెలుగు: the in-stock pill and the price must change while brand/model stay as the
// server sent them.
const meta = {
  title: "Store/StoreBody",
  component: StoreBody,
  parameters: { layout: "centered" },
  args: {
    products: sellableProducts,
    onSelectProduct: () => {},
  },
} satisfies Meta<typeof StoreBody>;

export default meta;
type Story = StoryObj<typeof meta>;

function Framed({ children }: { children: React.ReactNode }) {
  return (
    <MobileShell
      appBar={<AppBar title="Store" actions={<DesktopNav className="hidden md:flex" />} />}
      tabBar={<TabBar />}
    >
      {children}
    </MobileShell>
  );
}

/** The data state: an in-stock and an out-of-stock appliance. */
export const Loaded: Story = {
  render: (args) => (
    <Framed>
      <StoreBody {...args} />
    </Framed>
  ),
};

export const Loading: Story = {
  render: () => (
    <Framed>
      <StoreSkeleton />
    </Framed>
  ),
};

export const Failed: Story = {
  render: () => (
    <Framed>
      <ErrorState error={apiError(API_ERROR_CODES.network, "Failed to fetch")} onRetry={() => {}} />
    </Framed>
  ),
};

/** The store is genuinely bare — nothing on sale yet. */
export const NothingOnSale: Story = {
  render: () => (
    <Framed>
      <StoreEmpty />
    </Framed>
  ),
};

/** One product: no second card competing for attention. */
export const SingleProduct: Story = {
  render: (args) => (
    <Framed>
      <StoreBody {...args} products={singleProduct} />
    </Framed>
  ),
};

/** A product with no photo yet — AspectImage's tinted placeholder, never a blank card. */
export const MissingPhoto: Story = {
  render: (args) => (
    <Framed>
      <StoreBody {...args} products={[noImageProduct]} />
    </Framed>
  ),
};

/** A long description, proving the two-line clamp keeps card heights even down the grid. */
export const LongDescription: Story = {
  render: (args) => (
    <Framed>
      <StoreBody {...args} products={[longDescriptionProduct, ...sellableProducts]} />
    </Framed>
  ),
};

/** The same grid at a desktop breakpoint — a centered `max-w-7xl` multi-column layout. */
export const Desktop: Story = {
  parameters: { frame: { width: 1280, height: 900 } },
  render: (args) => (
    <Framed>
      <StoreBody {...args} />
    </Framed>
  ),
};
