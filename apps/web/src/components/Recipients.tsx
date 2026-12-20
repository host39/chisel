import type { AiCapabilities } from "@chisel/contracts";
import { fetchCapabilities } from "@web/api/routes/ai";
import { useEffect, useState } from "react";

const roles = [
  ["chat", "Conversation"],
  ["vision", "Floor Plans and Photos"],
  ["image", "Room Renders and Reference Crops"],
] as const;

export function Recipients() {
  const [recipients, setRecipients] = useState<AiCapabilities>();

  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 10000);
    fetchCapabilities(controller.signal)
      .then((data) => {
        if (!controller.signal.aborted) setRecipients(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setRecipients(undefined);
      })
      .finally(() => window.clearTimeout(timeout));
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, []);

  if (!recipients || !roles.some(([role]) => recipients[role])) return null;

  return (
    <section className="mt-8 border-rule border-t pt-5 text-left text-sm">
      <h2 className="font-semibold">Who Receives Your Data</h2>
      <dl>
        {roles.map(([role, label]) => {
          const recipient = recipients[role];
          if (!recipient) return null;
          return (
            <div key={role} className="mt-3 wrap-anywhere">
              <dt>{label}</dt>
              <dd>
                {recipient.provider} · {recipient.model}
              </dd>
            </div>
          );
        })}
      </dl>
    </section>
  );
}
