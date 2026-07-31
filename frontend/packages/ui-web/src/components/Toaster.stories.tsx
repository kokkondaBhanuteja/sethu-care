import type { Meta, StoryObj } from "@storybook/react-vite";

import { Button } from "./Button";
import { Toaster } from "./Toaster";
import type { ToastTone } from "./Toast";
import { useToastQueue, queueToast } from "../lib/toastQueue";

// apps/customer and apps/provider each mount one <Toaster>, fed from anywhere (a mutation-error
// bridge included) via queueToast() — see ../lib/toastQueue.ts. Every story starts from an empty
// queue: the store is a module-level singleton, so without this reset a toast left over from the
// previous story would carry into the next one.
const meta = {
  title: "UI/Toaster",
  component: Toaster,
  tags: ["autodocs"],
  args: { dismissLabel: "Dismiss", bottomOffsetRem: 1 },
  decorators: [
    (Story) => {
      useToastQueue.setState({ toasts: [] });
      return <Story />;
    },
  ],
} satisfies Meta<typeof Toaster>;

export default meta;
type Story = StoryObj<typeof meta>;

const DEMO_TOASTS: ReadonlyArray<{ label: string; title: string; tone: ToastTone }> = [
  { label: "Show success", tone: "success", title: "Invoice saved" },
  { label: "Show danger", tone: "danger", title: "Payment failed" },
  { label: "Show info", tone: "info", title: "Sync in progress" },
];

function ToasterDemoButtons() {
  return (
    <div className="flex flex-wrap gap-3">
      {DEMO_TOASTS.map((demoToast) => (
        <Button
          key={demoToast.label}
          variant="outline"
          onClick={() => queueToast({ title: demoToast.title, tone: demoToast.tone })}
        >
          {demoToast.label}
        </Button>
      ))}
    </div>
  );
}

export const Tones: Story = {
  render: (args) => (
    <>
      <ToasterDemoButtons />
      <Toaster {...args} />
    </>
  ),
};

/** apps/customer sits its action bar lower than apps/provider's, so the offset is a prop rather
 *  than a value either app owns exclusively. */
export const LiftedOffset: Story = {
  args: { bottomOffsetRem: 5 },
  render: (args) => (
    <>
      <ToasterDemoButtons />
      <Toaster {...args} />
    </>
  ),
};

function StackingDemoButton() {
  return (
    <Button
      variant="outline"
      onClick={() => {
        queueToast({ title: "First failure", tone: "danger" });
        queueToast({ title: "Second failure", tone: "danger" });
        queueToast({ title: "Third failure", tone: "danger" });
        queueToast({ title: "Fourth failure (drops the first)", tone: "danger" });
      }}
    >
      Queue four toasts
    </Button>
  );
}

export const Stacking: Story = {
  render: (args) => (
    <>
      <StackingDemoButton />
      <Toaster {...args} />
    </>
  ),
};
