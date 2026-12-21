import type { AiCapabilities } from "@chisel/contracts";
import { fetchCapabilities } from "@web/api/routes/ai";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";

const roles = [
  ["chat", "Conversation"],
  ["vision", "Floor Plans and Photos"],
  ["image", "Room Renders and Reference Crops"],
] as const;

const recipientsContext = createContext<AiCapabilities | undefined>(undefined);

export function useRecipients() {
  return useContext(recipientsContext);
}

export function Connections({ children }: { children: ReactNode }) {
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

  return <recipientsContext.Provider value={recipients}>{children}</recipientsContext.Provider>;
}

export function Recipients() {
  const recipients = useRecipients();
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
