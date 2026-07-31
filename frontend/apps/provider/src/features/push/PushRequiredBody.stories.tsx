import type { Meta, StoryObj } from "@storybook/react-vite";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { PushRequiredBody } from "./PushRequiredBody";

// The blocking screen a technician lands on until push is granted. Switch the toolbar to
// हिन्दी/తెలుగు: the `provider` namespace ships English placeholders for hi/te (recorded exception,
// mirrors the `live` namespace) — see packages/i18n's CLAUDE.md.
const meta = {
  title: "Push/PushRequiredBody",
  component: PushRequiredBody,
  parameters: { layout: "centered" },
  args: {
    status: "prompt",
    isWeb: false,
    onEnable: () => {},
    onOpenSettings: () => {},
    title: "Turn on notifications",
    explainer:
      "New jobs are sent to you only as a push notification — there is no other way to know one has arrived.",
    deniedTitle: "Notifications are off",
    deniedExplainer:
      "You turned off notifications for this app. Turn them back on in Settings to keep receiving jobs.",
    deniedExplainerWeb:
      "Notifications are blocked for this site. Check your browser's site settings to turn them back on and keep receiving jobs.",
    enableLabel: "Enable notifications",
    openSettingsLabel: "Open Settings",
  },
} satisfies Meta<typeof PushRequiredBody>;

export default meta;
type Story = StoryObj<typeof meta>;

function Framed({ children }: { children: React.ReactNode }) {
  return (
    <MobileShell appBar={<AppBar title="Turn on notifications" showBack={false} />}>
      {children}
    </MobileShell>
  );
}

/** Never yet asked. The explainer runs BEFORE the OS prompt — this is that explanation. */
export const NotYetAsked: Story = {
  render: (args) => (
    <Framed>
      <PushRequiredBody {...args} status="prompt" />
    </Framed>
  ),
};

/**
 * Already denied. iOS cannot re-show a declined prompt in-app, so the only remaining action is a
 * deep link to this app's own Settings page.
 */
export const Denied: Story = {
  render: (args) => (
    <Framed>
      <PushRequiredBody {...args} status="denied" />
    </Framed>
  ),
};

/**
 * Denied, on web. There is no button at all — `openAppSettings` cannot deep-link into a browser's
 * own site-permissions panel, so a technician on a mobile browser used to see an "Open Settings"
 * button that did nothing when tapped. The instructional copy replaces it instead.
 */
export const DeniedOnWeb: Story = {
  render: (args) => (
    <Framed>
      <PushRequiredBody {...args} status="denied" isWeb />
    </Framed>
  ),
};
