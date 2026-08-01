import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { DesktopNav } from "../../layouts/DesktopNav";
import { TabBar } from "../../layouts/TabBar";
import { HistoryBody } from "./HistoryBody";
import type { HistoryEntry, HistoryGroups } from "./history.api";

function entry(overrides: Partial<HistoryEntry>): HistoryEntry {
  return {
    bookingId: "bk-1",
    state: "SEARCHING",
    serviceName: "AC service & deep clean",
    city: "Bengaluru",
    quotedTotal: "599.00",
    createdAt: new Date("2026-07-30T09:00:00+05:30"),
    technicianName: "",
    paymentStatus: "",
    ...overrides,
  };
}

const groups: HistoryGroups = {
  active: [
    entry({ bookingId: "bk-1", state: "SEARCHING" }),
    entry({
      bookingId: "bk-2",
      state: "EN_ROUTE",
      serviceName: "Tap & mixer repair",
      technicianName: "Asha Reddy",
    }),
  ],
  completed: [
    entry({
      bookingId: "bk-3",
      state: "COMPLETED",
      serviceName: "Refrigerator repair",
      createdAt: new Date("2026-07-12T11:00:00+05:30"),
      technicianName: "Imran Sheikh",
      paymentStatus: "PAID",
    }),
  ],
};

const meta = {
  title: "History/HistoryBody",
  component: HistoryBody,
  parameters: { layout: "centered" },
  args: { groups, tab: "active", onTabChange: () => {}, onOpen: () => {} },
} satisfies Meta<typeof HistoryBody>;

export default meta;
type Story = StoryObj<typeof meta>;

function Framed({ children }: { children: React.ReactNode }) {
  return (
    <MobileShell
      appBar={<AppBar title="Bookings" actions={<DesktopNav className="hidden md:flex" />} />}
      tabBar={<TabBar />}
    >
      {children}
    </MobileShell>
  );
}

/** Switch tabs: only two, because D4 hides cancelled and failed from the customer entirely. */
export const Interactive: Story = {
  render: (args) => {
    const [tab, setTab] = useState<"active" | "completed">("active");
    return (
      <Framed>
        <HistoryBody {...args} tab={tab} onTabChange={setTab} />
      </Framed>
    );
  },
};

export const CompletedTab: Story = {
  render: (args) => (
    <Framed>
      <HistoryBody {...args} tab="completed" />
    </Framed>
  ),
};

/** Nothing in progress — a normal state, distinct from having never completed anything. */
export const EmptyActive: Story = {
  render: (args) => (
    <Framed>
      <HistoryBody {...args} groups={{ active: [], completed: groups.completed }} />
    </Framed>
  ),
};

/** Nothing ever completed — a different fact, so a different sentence. */
export const EmptyCompleted: Story = {
  render: (args) => (
    <Framed>
      <HistoryBody {...args} tab="completed" groups={{ active: groups.active, completed: [] }} />
    </Framed>
  ),
};

/** No amount on the row: the price is omitted rather than rendered as a bare currency symbol. */
export const WithoutAmount: Story = {
  render: (args) => (
    <Framed>
      <HistoryBody {...args} groups={{ active: [entry({ quotedTotal: "" })], completed: [] }} />
    </Framed>
  ),
};

/** At a desktop breakpoint: the list centers at `max-w-3xl` and the TabBar is replaced by DesktopNav. */
export const Desktop: Story = {
  parameters: { frame: { width: 1280, height: 900 } },
  render: (args) => (
    <Framed>
      <HistoryBody {...args} />
    </Framed>
  ),
};
