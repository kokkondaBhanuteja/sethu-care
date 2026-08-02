import type { Meta, StoryObj } from "@storybook/react-vite";

import { ProductImages } from "./ProductImages";
import type { ProductImage } from "./products.types";

// The gallery + sign→PUT→record upload button (mirrors the technician work-photo flow). Unstoried
// before this Storybook setup existed, same as the rest of this feature.

const IMAGE_FIXTURES: readonly ProductImage[] = [
  {
    id: "img-1",
    url: "https://images.unsplash.com/photo-1626806787461-102c1bfaaea1?w=400",
    sortOrder: 0,
  },
  {
    id: "img-2",
    url: "https://images.unsplash.com/photo-1626806819282-2c1dc01a5e0c?w=400",
    sortOrder: 1,
  },
];

const meta = {
  title: "Products/ProductImages",
  component: ProductImages,
  parameters: { layout: "padded" },
  args: {
    images: [],
    isUploading: false,
    onUpload: () => {},
  },
} satisfies Meta<typeof ProductImages>;

export default meta;
type Story = StoryObj<typeof meta>;

/** No photo yet — this is the state that keeps `ProductForm`'s Sellable switch disabled. */
export const Empty: Story = {};

/** A product with photos already recorded. */
export const WithImages: Story = {
  args: { images: IMAGE_FIXTURES },
};

/** The sign→PUT→record round trip in flight. */
export const Uploading: Story = {
  args: { images: IMAGE_FIXTURES, isUploading: true },
};
