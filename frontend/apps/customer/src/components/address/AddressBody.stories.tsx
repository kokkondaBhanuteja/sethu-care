import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { ActionBar, AppBar, Button, MobileShell } from "@sethu/ui-web";

import { AddressBody } from "./AddressBody";
import { AddressFormSheet } from "./AddressFormSheet";
import type { CustomerAddress } from "../../queries/address.api";

const addresses: CustomerAddress[] = [
  {
    id: "ad-1",
    label: "Home",
    line1: "14 Residency Rd",
    line2: "Near Mayo Hall",
    city: "Bengaluru",
    pincode: "560025",
    isDefault: true,
  },
  {
    id: "ad-2",
    label: "Office",
    line1: "Prestige Shantiniketan, Block 7",
    line2: "",
    city: "Bengaluru",
    pincode: "560048",
    isDefault: false,
  },
];

const meta = {
  title: "Address/AddressBody",
  component: AddressBody,
  parameters: { layout: "centered" },
  args: { addresses, selectedId: "ad-1", onSelect: () => {}, onAddNew: () => {} },
} satisfies Meta<typeof AddressBody>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The booking flow's frame: no action bar at all until something is selected. */
function Framed({
  children,
  canContinue = true,
}: {
  children: React.ReactNode;
  canContinue?: boolean;
}) {
  return (
    <MobileShell
      appBar={<AppBar title="Select an address" showBack backLabel="Back" onBack={() => {}} />}
      actionBar={
        canContinue ? (
          <ActionBar>
            <Button className="h-12 w-full">Use this address</Button>
          </ActionBar>
        ) : undefined
      }
    >
      {children}
    </MobileShell>
  );
}

/**
 * The appliance store's checkout frame: the SAME list under the cart's own lines, so the bar always
 * shows the total and Checkout is disabled — with a reason — until an address is chosen.
 */
function CheckoutFramed({
  children,
  canContinue = true,
}: {
  children: React.ReactNode;
  canContinue?: boolean;
}) {
  return (
    <MobileShell
      appBar={<AppBar title="Cart" showBack backLabel="Back" onBack={() => {}} />}
      actionBar={
        <ActionBar
          caption={
            <>
              <span className="block">Total ₹25,999</span>
              {canContinue ? null : (
                <span className="block">Choose a delivery address to continue</span>
              )}
            </>
          }
        >
          <Button className="h-12 w-full" disabled={!canContinue}>
            Checkout
          </Button>
        </ActionBar>
      }
    >
      {children}
    </MobileShell>
  );
}

/** The default is preselected — making someone tap a single option carries no information. */
export const WithSaved: Story = {
  render: (args) => {
    const [selected, setSelected] = useState<string | null>("ad-1");
    return (
      <Framed>
        <AddressBody {...args} selectedId={selected} onSelect={setSelected} />
      </Framed>
    );
  },
};

/** First booking: nothing saved, so there is nothing to continue with until one is added. */
export const Empty: Story = {
  render: (args) => (
    <Framed canContinue={false}>
      <AddressBody {...args} addresses={[]} selectedId={null} />
    </Framed>
  ),
};

/** The full address on its own lines: this is the one screen where every part must be checkable. */
export const LongAddress: Story = {
  render: (args) => (
    <Framed>
      <AddressBody
        {...args}
        addresses={[
          {
            ...addresses[0]!,
            line1: "Flat 402, Prestige Shantiniketan Block 7, Whitefield Main Road",
            line2: "Opposite the ITPL gate, beside the water tank",
          },
        ]}
      />
    </Framed>
  ),
};

/** The add-address form. Pincode is validated against the same pattern as the database CHECK. */
export const FormOpen: Story = {
  render: (args) => {
    const [open, setOpen] = useState(true);
    return (
      <Framed>
        <AddressBody {...args} onAddNew={() => setOpen(true)} />
        <AddressFormSheet open={open} onOpenChange={setOpen} onSave={() => {}} isSaving={false} />
      </Framed>
    );
  },
};

/** Saving: the submit disables so a double tap cannot create two addresses. */
export const FormSaving: Story = {
  render: (args) => (
    <Framed>
      <AddressBody {...args} />
      <AddressFormSheet open onOpenChange={() => {}} onSave={() => {}} isSaving />
    </Framed>
  ),
};

/**
 * The appliance store's checkout, with an address already chosen. Same component, different
 * heading — the list answers "where does the washing machine go?" here, not "where is the
 * technician going?".
 */
export const CheckoutDelivery: Story = {
  render: (args) => {
    const [selected, setSelected] = useState<string | null>("ad-1");
    return (
      <CheckoutFramed>
        <AddressBody
          {...args}
          title="Delivery address"
          selectedId={selected}
          onSelect={setSelected}
        />
      </CheckoutFramed>
    );
  },
};

/**
 * A first-time buyer at checkout: nothing saved, Checkout inert and SAYING why, and the one way
 * forward is the add button. This is the case POST /orders/checkout's required delivery_address_id
 * exists for — the customer must be able to add an address and carry on, never dead-end here.
 */
export const CheckoutNoAddressYet: Story = {
  render: (args) => (
    <CheckoutFramed canContinue={false}>
      <AddressBody {...args} title="Delivery address" addresses={[]} selectedId={null} />
    </CheckoutFramed>
  ),
};

/** At a desktop breakpoint: the list centers at `max-w-2xl`, a reading width rather than a grid. */
export const Desktop: Story = {
  parameters: { frame: { width: 1280, height: 900 } },
  render: (args) => {
    const [selected, setSelected] = useState<string | null>("ad-1");
    return (
      <Framed>
        <AddressBody {...args} selectedId={selected} onSelect={setSelected} />
      </Framed>
    );
  },
};
