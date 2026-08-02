import type { Meta, StoryObj } from "@storybook/react-vite";

import { ProductForm } from "./ProductForm";
import type { Category, ProductFormValues } from "./products.types";

// The appliance-store catalogue form — create and edit share one component (see
// features/products/CLAUDE.md). Unstoried until this Storybook setup existed, alongside every other
// products screen — see apps/admin/CLAUDE.md.

const CATEGORY_FIXTURES: readonly Category[] = [
  { id: "cat-appliances", name: "Appliances" },
  { id: "cat-kitchen", name: "Kitchen" },
];

const EMPTY_VALUES: ProductFormValues = {
  categoryId: "",
  brand: "",
  model: "",
  listPrice: "",
  description: "",
  warrantyMonths: 0,
};

const FILLED_VALUES: ProductFormValues = {
  categoryId: "cat-appliances",
  brand: "Whirlpool",
  model: "FreshCare 7kg",
  listPrice: "25999",
  description: "Front-load washing machine with steam wash.",
  warrantyMonths: 24,
};

const meta = {
  title: "Products/ProductForm",
  component: ProductForm,
  parameters: { layout: "padded" },
  args: {
    mode: "create",
    categories: CATEGORY_FIXTURES,
    initialValues: EMPTY_VALUES,
    initialIsSellable: false,
    hasImage: false,
    isSaving: false,
    onCreate: () => {},
    onUpdate: () => {},
  },
} satisfies Meta<typeof ProductForm>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A fresh draft: category picker shown (fixed once created — no re-categorise operation exists),
 *  no Sellable switch yet (meaningless before the product has an id or an image). */
export const Create: Story = {};

/** Editing a product that already has a photo — Sellable is enabled and togglable. */
export const EditWithImage: Story = {
  args: {
    mode: "edit",
    initialValues: FILLED_VALUES,
    initialIsSellable: true,
    hasImage: true,
  },
};

/**
 * Editing a product with NO photo yet — Sellable stays disabled with its hint visible. This is the
 * exact pairing `ProductImages`'s empty state feeds into: nobody could see whether the hint text and
 * the disabled switch actually rendered together before this story existed.
 */
export const EditWithoutImage: Story = {
  args: {
    mode: "edit",
    initialValues: FILLED_VALUES,
    initialIsSellable: false,
    hasImage: false,
  },
};

/** The create/save request in flight — the submit button shows its loading state. */
export const Saving: Story = {
  args: {
    mode: "edit",
    initialValues: FILLED_VALUES,
    initialIsSellable: true,
    hasImage: true,
    isSaving: true,
  },
};
