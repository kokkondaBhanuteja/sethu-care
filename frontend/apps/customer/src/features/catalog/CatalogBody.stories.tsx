import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { API_ERROR_CODES, apiError } from "@sethu/api-client";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { ErrorState } from "../../components/states/ErrorState";
import { DesktopNav } from "../../layouts/DesktopNav";
import { TabBar } from "../../layouts/TabBar";
import { CatalogBody } from "./CatalogBody";
import { CatalogSkeleton } from "./CatalogSkeleton";
import {
  catalogSections,
  longDescriptionSection,
  singleSection,
  sparseSection,
} from "./catalog.fixtures";

// All four data states plus the awkward cases, every one from a fixture and none needing a transport.
// Switch the toolbar to हिन्दी or తెలుగు: the search placeholder, the price line and the duration must
// all change, while the category and service names stay as the server sent them.
const meta = {
  title: "Catalog/CatalogBody",
  component: CatalogBody,
  parameters: { layout: "centered" },
  args: {
    sections: catalogSections,
    query: "",
    onQueryChange: () => {},
    onSelectService: () => {},
  },
} satisfies Meta<typeof CatalogBody>;

export default meta;
type Story = StoryObj<typeof meta>;

function Framed({ children }: { children: React.ReactNode }) {
  return (
    <MobileShell
      appBar={
        <AppBar title="What needs fixing?" actions={<DesktopNav className="hidden md:flex" />} />
      }
      tabBar={<TabBar />}
    >
      {children}
    </MobileShell>
  );
}

/** The data state: two categories, three services. */
export const Loaded: Story = {
  render: (args) => (
    <Framed>
      <CatalogBody {...args} />
    </Framed>
  ),
};

/** Type into the box — filtering is instant because the whole catalogue is already in memory. */
export const Searchable: Story = {
  render: (args) => {
    const [query, setQuery] = useState("");
    const filtered = query.trim().length >= 2 ? filterFixture(query) : catalogSections;
    return (
      <Framed>
        <CatalogBody {...args} sections={filtered} query={query} onQueryChange={setQuery} />
      </Framed>
    );
  },
};

/**
 * A search that matched nothing. THE SEARCH BOX IS STILL THERE — that is the point. An empty state
 * that replaces the whole body takes the input with it and leaves the customer unable to clear the
 * term that caused the result.
 */
export const NoSearchResults: Story = {
  render: (args) => (
    <Framed>
      <CatalogBody {...args} sections={[]} query="dishwasher" />
    </Framed>
  ),
};

/** The catalogue is genuinely bare — a different message from "no results", and not the customer's problem. */
export const NothingOffered: Story = {
  render: (args) => (
    <Framed>
      <CatalogBody {...args} sections={[]} />
    </Framed>
  ),
};

export const Loading: Story = {
  render: () => (
    <Framed>
      <CatalogSkeleton />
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

/** One category: no second heading to give the page rhythm, so the spacing has to hold on its own. */
export const SingleCategory: Story = {
  render: (args) => (
    <Framed>
      <CatalogBody {...args} sections={singleSection} />
    </Framed>
  ),
};

/**
 * A service with no variants and no duration. The price line is OMITTED rather than rendered as
 * "From ₹0", which would read as free — the mappers permit this shape, so the card has to survive it.
 *
 * Its `slug` is also empty, so this doubles as the "no photo sourced yet" case: the card's image tile
 * falls back to `AspectImage`'s tinted placeholder rather than a blank space above the text.
 */
export const MissingPriceAndDuration: Story = {
  render: (args) => (
    <Framed>
      <CatalogBody {...args} sections={sparseSection} />
    </Framed>
  ),
};

/**
 * The same catalogue at a desktop breakpoint: a centered `max-w-7xl` container with a multi-column
 * grid, rather than one mobile-width column stranded in a wide window. `parameters.frame` widens
 * Storybook's canvas for this one story only — see `.storybook/preview.tsx`.
 */
export const Desktop: Story = {
  parameters: { frame: { width: 1280, height: 900 } },
  render: (args) => (
    <Framed>
      <CatalogBody {...args} />
    </Framed>
  ),
};

/** A long description, proving the two-line clamp keeps card heights even down the list. */
export const LongDescription: Story = {
  render: (args) => (
    <Framed>
      <CatalogBody {...args} sections={longDescriptionSection} />
    </Framed>
  ),
};

// Mirrors useCatalog's filter so the story behaves like the screen without importing the hook (which
// would drag a QueryClient and the transport in with it).
function filterFixture(query: string) {
  const term = query.trim().toLowerCase();
  return catalogSections
    .map((section) => ({
      category: section.category,
      services: section.services.filter(
        (service) =>
          service.name.toLowerCase().includes(term) ||
          service.description.toLowerCase().includes(term),
      ),
    }))
    .filter((section) => section.services.length > 0);
}
