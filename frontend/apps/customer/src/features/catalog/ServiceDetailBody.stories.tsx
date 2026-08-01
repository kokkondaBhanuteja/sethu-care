import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { paiseToRupeeString } from "@sethu/domain";
import { ActionBar, AppBar, Button, MobileShell } from "@sethu/ui-web";

import { ServiceDetailBody } from "./ServiceDetailBody";
import { catalogSections, sparseSection } from "./catalog.fixtures";
import type { CatalogService } from "./catalog.types";

const multiVariant = catalogSections[0]!.services[0]!;
const singleVariant = catalogSections[0]!.services[1]!;
const noVariant = sparseSection[0]!.services[0]!;

const meta = {
  title: "Catalog/ServiceDetailBody",
  component: ServiceDetailBody,
  parameters: { layout: "centered" },
  args: {
    service: multiVariant,
    selectedVariantId: multiVariant.variants[0]!.id,
    onSelectVariant: () => {},
  },
} satisfies Meta<typeof ServiceDetailBody>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Renders the body inside the real chrome, including the ActionBar that owns the Book decision. */
function Framed({ service, children }: { service: CatalogService; children: React.ReactNode }) {
  const cheapest = service.variants[0];
  return (
    <MobileShell
      appBar={<AppBar title={service.name} showBack backLabel="Back" onBack={() => {}} />}
      actionBar={
        cheapest ? (
          <ActionBar caption={`Total ${paiseToRupeeString(cheapest.pricePaise)}`}>
            <Button className="h-12 w-full">Book now</Button>
          </ActionBar>
        ) : undefined
      }
    >
      {children}
    </MobileShell>
  );
}

/** Two variants, cheapest preselected — the state a customer normally arrives in. */
export const MultipleVariants: Story = {
  render: (args) => {
    const [selected, setSelected] = useState<string | null>(args.selectedVariantId);
    return (
      <Framed service={multiVariant}>
        <ServiceDetailBody
          service={multiVariant}
          selectedVariantId={selected}
          onSelectVariant={setSelected}
        />
      </Framed>
    );
  },
};

/** One variant. Still a radio group, so the price is visible rather than implied. */
export const SingleVariant: Story = {
  render: () => (
    <Framed service={singleVariant}>
      <ServiceDetailBody
        service={singleVariant}
        selectedVariantId={singleVariant.variants[0]!.id}
        onSelectVariant={() => {}}
      />
    </Framed>
  ),
};

/**
 * No variants at all: nothing to price, so nothing to book. The body says so plainly and the ActionBar
 * is ABSENT — a Book button here would fail, and a disabled one would leave the customer guessing why.
 *
 * `noVariant`'s `slug` is also empty (every optional field absent), so this doubles as the "no photo
 * sourced yet" case: the hero falls back to `AspectImage`'s tinted placeholder rather than the network
 * failing or the box collapsing.
 */
export const NotBookable: Story = {
  render: () => (
    <Framed service={noVariant}>
      <ServiceDetailBody service={noVariant} selectedVariantId={null} onSelectVariant={() => {}} />
    </Framed>
  ),
};

/**
 * A service with NO inclusions. The section is absent rather than falling back to a generic list.
 *
 * Showing the same four bullets under every service is how a guarantee stops meaning anything: the
 * customer learns it is boilerplate and stops reading it, including on the services where it is
 * specific and true.
 */
export const WithoutInclusions: Story = {
  render: () => (
    <Framed service={singleVariant}>
      <ServiceDetailBody
        service={singleVariant}
        selectedVariantId={singleVariant.variants[0]!.id}
        onSelectVariant={() => {}}
      />
    </Framed>
  ),
};

/**
 * Nothing selected. Reachable only briefly in practice — the screen preselects the cheapest — but the
 * body must not assume a selection exists, and selection has to read from border and weight rather
 * than colour alone.
 */
export const NothingSelected: Story = {
  render: () => (
    <Framed service={multiVariant}>
      <ServiceDetailBody
        service={multiVariant}
        selectedVariantId={null}
        onSelectVariant={() => {}}
      />
    </Framed>
  ),
};

/**
 * The same screen at a desktop breakpoint: the reading column centers at `max-w-3xl` instead of
 * filling the frame. `parameters.frame` widens Storybook's canvas for this one story only — see
 * `.storybook/preview.tsx`.
 */
export const Desktop: Story = {
  parameters: { frame: { width: 1280, height: 900 } },
  render: (args) => {
    const [selected, setSelected] = useState<string | null>(args.selectedVariantId);
    return (
      <Framed service={multiVariant}>
        <ServiceDetailBody
          service={multiVariant}
          selectedVariantId={selected}
          onSelectVariant={setSelected}
        />
      </Framed>
    );
  },
};
