import { Check } from "lucide-react";
import type { SupportedLanguage } from "@sethu/i18n";
import { useTranslation } from "@sethu/i18n";
import { Sheet, SheetContent, SheetHeader, SheetTitle, cn } from "@sethu/ui-web";

import { LANGUAGE_OPTIONS } from "./account.constants";

export interface LanguageSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  current: SupportedLanguage;
  onSelect: (language: SupportedLanguage) => void;
}

/**
 * The language picker.
 *
 * A bottom sheet rather than a nested screen: this is a three-item choice a customer may make while
 * standing in a doorway, and it should not cost them their place. `side="bottom"` is passed
 * explicitly because every consumer in the repo does — Sheet's default is not relied upon.
 *
 * Each option is labelled in its OWN language (see account.constants). The only localised text here
 * is the sheet's title, which is fine: someone who cannot read it can still recognise the script they
 * want in the list, which is the whole point of not translating the options.
 */
export function LanguageSheet({ open, onOpenChange, current, onSelect }: LanguageSheetProps) {
  const { t } = useTranslation("account");

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-card">
        <SheetHeader>
          <SheetTitle>{t("account.language")}</SheetTitle>
        </SheetHeader>

        <ul className="flex flex-col py-2">
          {LANGUAGE_OPTIONS.map((option) => {
            const isCurrent = option.code === current;
            return (
              <li key={option.code}>
                <button
                  type="button"
                  // The sheet closes on select. Leaving it open would show the list re-rendering into
                  // the new language, which reads as a glitch rather than as confirmation.
                  onClick={() => {
                    onSelect(option.code);
                    onOpenChange(false);
                  }}
                  aria-current={isCurrent ? "true" : undefined}
                  className={cn(
                    "flex min-h-12 w-full items-center justify-between gap-3 rounded-md px-3 text-left",
                    "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
                    isCurrent ? "bg-inset" : "hover:bg-inset",
                  )}
                >
                  <span
                    className={cn("text-base", isCurrent ? "font-semibold text-ink" : "text-ink")}
                  >
                    {option.name}
                  </span>
                  {isCurrent ? (
                    <Check className="size-5 shrink-0 text-primary" aria-hidden="true" />
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      </SheetContent>
    </Sheet>
  );
}
