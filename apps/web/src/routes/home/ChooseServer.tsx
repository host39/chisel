import { PageTitle } from "@web/components/Layout/PageTitle";
import { serverOrigin } from "@web/config";
import { type SubmitEvent, useState } from "react";

export function ChooseServer() {
  const [invalid, setInvalid] = useState(false);

  function connect(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const address = String(new FormData(event.currentTarget).get("server")).trim();
    const server = serverOrigin(address);
    if (server) window.location.assign(`/?server=${encodeURIComponent(server)}`);
    else setInvalid(true);
  }

  return (
    <form
      className="mx-auto flex min-h-[85svh] max-w-sm flex-col justify-center gap-6"
      onSubmit={connect}
    >
      <PageTitle page="Connect to a Server" />
      <img src="/chisel-lockup.svg" alt="Chisel" width="118" height="38" className="mb-6" />
      <h1 className="display">Connect to a Server</h1>
      <p className="text-sm">
        Enter the same Chisel API address you use on the web. Only connect to a server you trust
        with your plans and photos.
      </p>
      <label className="text-sm">
        Server Address
        <input
          className="field"
          name="server"
          required
          inputMode="url"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="https://chisel.example.com"
          aria-invalid={invalid}
          onChange={() => setInvalid(false)}
        />
      </label>
      {invalid && (
        <p role="alert" className="text-sm text-accent-pressed">
          Enter an HTTPS address with a host and optional port only.
        </p>
      )}
      <button
        type="submit"
        className="min-h-12 rounded-full bg-accent px-5 text-sm text-white active:bg-accent-pressed"
      >
        Connect
      </button>
    </form>
  );
}
