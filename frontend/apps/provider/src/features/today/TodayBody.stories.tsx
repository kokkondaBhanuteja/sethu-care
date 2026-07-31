import type { Meta, StoryObj } from "@storybook/react-vite";
import { API_ERROR_CODES, apiError } from "@sethu/api-client";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { ErrorState } from "../../components/states/ErrorState";
import { TodayBody } from "./TodayBody";
import { TodayEmpty } from "./TodayEmpty";
import { TodaySkeleton } from "./TodaySkeleton";
import { completedTodayJobs, longNameJob, oneActiveJob, severalActiveJobs } from "./today.fixtures";

// All four data states plus the two empties and the clamp case, every one from a fixture and none
// needing a transport. Switch the toolbar to हिन्दी or తెలుగు: the headings and state pills must
// change; the customer/service/address text stays as the server sent it.
const meta = {
  title: "Today/TodayBody",
  component: TodayBody,
  parameters: { layout: "centered" },
  args: {
    activeJobs: oneActiveJob,
    completedJobs: [],
    onOpenJob: () => {},
  },
} satisfies Meta<typeof TodayBody>;

export default meta;
type Story = StoryObj<typeof meta>;

function Framed({ children }: { children: React.ReactNode }) {
  return <MobileShell appBar={<AppBar title="Today's jobs" />}>{children}</MobileShell>;
}

export const Loading: Story = {
  render: () => (
    <Framed>
      <TodaySkeleton />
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

/** Offline: the technician cannot receive work and must act — go online. */
export const EmptyOffline: Story = {
  render: () => (
    <Framed>
      <TodayEmpty isOnline={false} />
    </Framed>
  ),
};

/** Online with nothing yet: the app is working; the technician should simply wait. */
export const EmptyOnline: Story = {
  render: () => (
    <Framed>
      <TodayEmpty isOnline={true} />
    </Framed>
  ),
};

export const OneActiveJob: Story = {
  render: (args) => (
    <Framed>
      <TodayBody {...args} />
    </Framed>
  ),
};

export const SeveralActiveJobs: Story = {
  render: (args) => (
    <Framed>
      <TodayBody {...args} activeJobs={severalActiveJobs} />
    </Framed>
  ),
};

/** Active work first, completed-today below it — never the other way round. */
export const ActiveAndCompletedToday: Story = {
  render: (args) => (
    <Framed>
      <TodayBody {...args} activeJobs={severalActiveJobs} completedJobs={completedTodayJobs} />
    </Framed>
  ),
};

/** Everything for today is already done: no "Active" heading, only "Completed today". */
export const CompletedOnly: Story = {
  render: (args) => (
    <Framed>
      <TodayBody {...args} activeJobs={[]} completedJobs={completedTodayJobs} />
    </Framed>
  ),
};

/** A long service name and a long address, proving the row survives without wrapping the card. */
export const LongServiceAndAddress: Story = {
  render: (args) => (
    <Framed>
      <TodayBody {...args} activeJobs={longNameJob} />
    </Framed>
  ),
};
