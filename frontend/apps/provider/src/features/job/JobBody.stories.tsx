import type { Meta, StoryObj } from "@storybook/react-vite";

import { JobBody } from "./JobBody";
import type { TechnicianJob } from "./job.api";

// The technician's entire app. Reviewed here because the real thing is only reachable with a live job and
// a valid SMS token — which is exactly the situation you cannot conjure while checking a layout.
const job: TechnicianJob = {
  bookingId: "bk-1",
  state: "ASSIGNED",
  serviceName: "AC service & deep clean",
  customerName: "Ravi Kumar",
  customerPhone: "+919876543210",
  address: "14 Residency Rd, Bengaluru, 560025",
  quotedTotal: "₹599",
  allowedActions: ["DEPART", "ESCALATE"],
};

const meta = {
  title: "Job/JobBody",
  component: JobBody,
  parameters: { layout: "centered" },
  args: {
    job,
    onAction: () => {},
    onVerifyWithCode: () => {},
    onPickPhoto: () => {},
    isBusy: false,
    photoCount: 0,
  },
} satisfies Meta<typeof JobBody>;

export default meta;
type Story = StoryObj<typeof meta>;

function Framed({ children }: { children: React.ReactNode }) {
  return (
    <div className="w-[390px] overflow-hidden rounded-2xl border border-border bg-canvas">
      {children}
    </div>
  );
}

function withJob(overrides: Partial<TechnicianJob>, extra: Partial<Story["args"]> = {}): Story {
  return {
    render: (args) => (
      <Framed>
        <JobBody {...args} job={{ ...job, ...overrides }} {...extra} />
      </Framed>
    ),
  };
}

/** Just assigned. One flow action, plus the escalate valve. */
export const Assigned: Story = withJob({});

export const EnRoute: Story = withJob({
  state: "EN_ROUTE",
  allowedActions: ["ARRIVE", "ESCALATE"],
});

/** At the door, waiting on the customer's attestation — so no flow action, only escalate and photos. */
export const Arrived: Story = withJob({
  state: "ARRIVED",
  allowedActions: ["ESCALATE"],
});

/**
 * THE FALLBACK. The customer cannot attest — no app, dead battery, phone left inside — so the server
 * still offers VERIFY_START to the technician, who asks them for the texted code. Without this button
 * that job is stuck, because the backend requires a code from anyone who is not the customer.
 */
export const ArrivedAwaitingCode: Story = withJob({
  state: "ARRIVED",
  allowedActions: ["VERIFY_START", "ESCALATE"],
});

/** The same fallback at the other end of the job. */
export const AwaitingCompletionCode: Story = withJob({
  state: "AWAITING_COMPLETION",
  allowedActions: ["VERIFY_COMPLETION", "ESCALATE"],
});

export const InProgress: Story = withJob({
  state: "IN_PROGRESS",
  allowedActions: ["REQUEST_COMPLETION", "ESCALATE"],
});

/** Photos already taken this visit — the count is immediate feedback that the upload landed. */
export const WithPhotos: Story = withJob(
  { state: "IN_PROGRESS", allowedActions: ["REQUEST_COMPLETION", "ESCALATE"] },
  { photoCount: 3 },
);

/** Uploading or transitioning: everything disables so a double tap cannot fire two actions. */
export const Busy: Story = withJob({}, { isBusy: true });

/**
 * A finished or reassigned job. No actions, and the page still READS — a technician scrolling ten SMS
 * threads for today's job must not meet an error screen.
 */
export const NothingToDo: Story = withJob({
  state: "COMPLETED",
  allowedActions: [],
});

/** No phone on the record: the call affordance is absent rather than a dead link. */
export const WithoutPhone: Story = withJob({ customerPhone: "" });

/** Long name and address, proving neither pushes the card past a 390px viewport. */
export const LongDetails: Story = withJob({
  customerName: "Venkata Subrahmanya Chandrasekhara Rao",
  address: "Flat 402, Prestige Shantiniketan Block 7, Whitefield Main Road, Bengaluru, 560048",
});
