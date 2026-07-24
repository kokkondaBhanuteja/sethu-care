import { Plus, StickyNote } from "lucide-react";
import { useTranslation } from "@sethu/i18n";

import { Button } from "../../components/ui/Button";
import { formatDateShort } from "../../lib/format";
import { CustomerSection } from "./CustomerSection";
import type { CustomerNote } from "./customers.types";

/** Internal notes (§6.24) — admin-only context, newest first, with the author and date on each. */
export function CustomerNotesCard({
  notes,
  onAddNote,
}: {
  notes: readonly CustomerNote[];
  onAddNote: () => void;
}) {
  const { t } = useTranslation("adminCustomers");

  return (
    <CustomerSection
      icon={<StickyNote />}
      accent="amber"
      title={t("notes.title")}
      actions={
        <Button variant="outline" size="inline" iconStart={Plus} onClick={onAddNote}>
          {t("notes.add")}
        </Button>
      }
    >
      {notes.length === 0 ? (
        <p className="text-label text-text-3">{t("notes.empty")}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {notes.map((note) => (
            <li key={note.id}>
              <p className="text-label text-ink">{note.text}</p>
              <p className="text-caption text-text-3">
                {note.author} · {formatDateShort(note.createdAt)}
              </p>
            </li>
          ))}
        </ul>
      )}
    </CustomerSection>
  );
}
