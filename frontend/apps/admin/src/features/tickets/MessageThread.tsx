import { useTranslation } from "@sethu/i18n";

import { cx } from "../../lib/cx";
import { formatDateTime } from "../../lib/format";
import { MESSAGE_AUTHORS, type TicketMessage } from "./tickets.types";

/**
 * The §6.26 conversation: customer messages left, admin right, system events centred. Internal
 * notes are drawn distinct — an amber card with an explicit label — because sending one to a
 * customer by mistake is a well-known failure mode, prevented here by treatment, not just by intent.
 */
export function MessageThread({ messages }: { messages: readonly TicketMessage[] }) {
  const { t } = useTranslation("adminTickets");

  return (
    <ul className="flex flex-col gap-3">
      {messages.map((message) => {
        if (message.author === MESSAGE_AUTHORS.system) {
          return (
            <li key={message.id} className="text-center">
              <span className="text-caption text-text-3">{message.text}</span>
            </li>
          );
        }

        const isAdmin = message.author === MESSAGE_AUTHORS.admin;
        return (
          <li key={message.id} className={cx("flex", isAdmin ? "justify-end" : "justify-start")}>
            <div
              className={cx(
                "max-w-md rounded-card px-3 py-2",
                message.internal
                  ? "border border-warning-border bg-tint-amber-bg"
                  : isAdmin
                    ? "bg-info-bg"
                    : "bg-inset",
              )}
            >
              {message.internal ? (
                <span className="mb-0.5 block text-caption font-semibold text-warning-fg">
                  {t("thread.internalNote")}
                </span>
              ) : null}
              <p className="whitespace-pre-wrap text-label text-ink">{message.text}</p>
              <span className="mt-1 block text-caption text-text-3">
                {message.authorName} · {formatDateTime(message.createdAt)}
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
