import type { Session } from "@web/encryption/session";
import type { Store } from "@web/encryption/store";
import { createContext, useContext } from "react";

export type Encryption = {
  /** Missing without an account, and then encryption is not offered. */
  session?: Session;
  /** The opened homes while encryption is on. */
  store?: Store;
  /** Reads the vault again and shows what fits it. */
  restart: () => void;
  turnOff: () => void;
};

export const EncryptionContext = createContext<Encryption>({
  restart: () => undefined,
  turnOff: () => undefined,
});

export function useEncryption() {
  return useContext(EncryptionContext);
}
