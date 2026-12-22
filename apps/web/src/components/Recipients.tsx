import type { AiCapabilities, Recipient } from "@chisel/contracts";
import { fetchCapabilities } from "@web/api/routes/ai";
import { createContext, type ReactNode, useContext, useEffect, useState } from "react";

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

export function recipientName({ provider, model }: Recipient) {
  return `${model} on ${provider}`;
}
