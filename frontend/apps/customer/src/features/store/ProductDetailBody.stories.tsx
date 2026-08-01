import type { Meta, StoryObj } from "@storybook/react-vite";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { ProductDetailBody } from "./ProductDetailBody";
import { longDescriptionProduct, noImageProduct, sellableProducts } from "./store.fixtures";

const meta = {
  title: "Store/ProductDetailBody",
  component: ProductDetailBody,
  parameters: { layout: "centered" },
  args: {
    product: sellableProducts[0]!,
    onAddToCart: () => {},
  },
} satisfies Meta<typeof ProductDetailBody>;

export default meta;
type Story = StoryObj<typeof meta>;

function Framed({ children }: { children: React.ReactNode }) {
  return (
    <MobileShell appBar={<AppBar title="Whirlpool FreshCare 7kg" showBack backLabel="Back" />}>
      {children}
    </MobileShell>
  );
}

/** Two photos: the thumbnail strip appears, and clicking one swaps the hero. */
export const Loaded: Story = {
  render: (args) => (
    <Framed>
      <ProductDetailBody {...args} />
    </Framed>
  ),
};

/** Out of stock — the pill reads differently but nothing else about the layout changes. */
export const OutOfStock: Story = {
  render: (args) => (
    <Framed>
      <ProductDetailBody {...args} product={sellableProducts[1]!} />
    </Framed>
  ),
};

/** A single photo — no thumbnail strip, since there is nothing to switch between. */
export const SinglePhoto: Story = {
  render: (args) => (
    <Framed>
      <ProductDetailBody
        {...args}
        product={{ ...sellableProducts[0]!, images: [sellableProducts[0]!.images[0]!] }}
      />
    </Framed>
  ),
};

/** No photo at all — AspectImage's tinted placeholder, never a blank hero. */
export const MissingPhoto: Story = {
  render: (args) => (
    <Framed>
      <ProductDetailBody {...args} product={noImageProduct} />
    </Framed>
  ),
};

/** A long description, proving the reading column wraps rather than overflowing. */
export const LongDescription: Story = {
  render: (args) => (
    <Framed>
      <ProductDetailBody {...args} product={longDescriptionProduct} />
    </Framed>
  ),
};

/** The same detail at a desktop breakpoint — a centered `max-w-3xl` reading column. */
export const Desktop: Story = {
  parameters: { frame: { width: 1280, height: 900 } },
  render: (args) => (
    <Framed>
      <ProductDetailBody {...args} />
    </Framed>
  ),
};
