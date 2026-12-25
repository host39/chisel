import type { Session } from "@web/encryption/session";
import type { Store } from "@web/encryption/store";
import { createContext, useContext } from "react";

export type Encryption = {
  /** Present inside the signed-in workspace. */
  session?: Session;
  /** The opened homes after verification. */
  store?: Store;
  /** Reads the vault again and shows what fits it. */
  restart: () => void;
};

export const EncryptionContext = createContext<Encryption>({
  restart: () => undefined,
});

export function useEncryption() {
  return useContext(EncryptionContext);
}
