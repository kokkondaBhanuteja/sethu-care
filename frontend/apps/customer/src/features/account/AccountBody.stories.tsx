import { useState } from "react";
import type { Meta, StoryObj } from "@storybook/react-vite";
import type { SupportedLanguage } from "@sethu/i18n";
import { AppBar, MobileShell } from "@sethu/ui-web";

import { DesktopNav } from "../../layouts/DesktopNav";
import { TabBar } from "../../layouts/TabBar";
import { AccountBody } from "./AccountBody";
import { LanguageSheet } from "./LanguageSheet";

// The first real screen, and the one that proves the locale toolbar works — switch the toolbar to
// हिन्दी and every label here must change while the LANGUAGE NAMES stay in their own scripts.
const meta = {
  title: "Account/AccountBody",
  component: AccountBody,
  parameters: { layout: "centered" },
  args: {
    name: "Ravi Kumar",
    language: "en",
    onOpenLanguage: () => {},
    versionLabel: "v0.0.0 · Development",
  },
} satisfies Meta<typeof AccountBody>;

export default meta;
type Story = StoryObj<typeof meta>;

function Framed({ children }: { children: React.ReactNode }) {
  return (
    <MobileShell
      appBar={<AppBar title="Account" actions={<DesktopNav className="hidden md:flex" />} />}
      tabBar={<TabBar />}
    >
      {children}
    </MobileShell>
  );
}

export const SignedIn: Story = {
  render: (args) => (
    <Framed>
      <AccountBody {...args} onSignOut={() => {}} />
    </Framed>
  ),
};

/**
 * Anonymous. No sign-out affordance, because there is no session to end — but the language row still
 * works, which is the reason this tab is reachable without an account at all.
 */
export const Anonymous: Story = {
  render: (args) => (
    <Framed>
      <AccountBody {...args} name={null} />
    </Framed>
  ),
};

/** A name long enough to prove it truncates rather than widening the card past a 390px viewport. */
export const LongName: Story = {
  render: (args) => (
    <Framed>
      <AccountBody
        {...args}
        name="Venkata Subrahmanya Chandrasekhara Rao Bahadur"
        onSignOut={() => {}}
      />
    </Framed>
  ),
};

/** The row shows the current language in its OWN script, not the English word for it. */
export const Telugu: Story = {
  render: (args) => (
    <Framed>
      <AccountBody {...args} language="te" onSignOut={() => {}} />
    </Framed>
  ),
};

/**
 * The picker open. Every option is labelled in its own language on purpose: a customer stranded in a
 * script they cannot read must still be able to find their way out, which localised option labels
 * would make impossible.
 */
/** At a desktop breakpoint: the card centers at `max-w-3xl` and the TabBar is replaced by DesktopNav. */
export const Desktop: Story = {
  parameters: { frame: { width: 1280, height: 900 } },
  render: (args) => (
    <Framed>
      <AccountBody {...args} onSignOut={() => {}} />
    </Framed>
  ),
};

export const LanguagePicker: Story = {
  render: (args) => {
    const [open, setOpen] = useState(true);
    const [language, setLanguage] = useState<SupportedLanguage>("en");
    return (
      <Framed>
        <AccountBody
          {...args}
          language={language}
          onOpenLanguage={() => setOpen(true)}
          onSignOut={() => {}}
        />
        <LanguageSheet
          open={open}
          onOpenChange={setOpen}
          current={language}
          onSelect={setLanguage}
        />
      </Framed>
    );
  },
};
