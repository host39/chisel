import type { AiCapabilities, OptionResponse, PhotoResponse } from "@chisel/contracts";
import { editOption } from "@web/api/routes/design";
import { type SubmitEvent, useState } from "react";

type Props = {
  project: string;
  option: OptionResponse;
  roles: AiCapabilities;
  room: number;
  references: PhotoResponse[];
  save: (value: OptionResponse) => void;
};
export function Conversation({ project, option, roles, room, references, save }: Props) {
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const target = option.layout.rooms[room];
  async function send(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const instruction = String(new FormData(form).get("request")).trim();
    if (!target || !instruction) return;
    setError("");
    setBusy(true);
    try {
      const next = await editOption(project, option.id, {
        room,
        instruction,
        reference: reference || null,
      });
      save(next);
      form.reset();
      setReference("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t save your edit.");
    } finally {
      setBusy(false);
    }
  }
  if (!target) return <p>Select a room to request a change.</p>;
  return (
    <form onSubmit={send} className="grid gap-3 border-rule border-t py-4">
      <h3 className="home-title">Change {target.name}</h3>
      <p className="text-sm">
        {roles.chat?.provider} · {roles.chat?.model} receives your request, project notes, room
        layout and existing changes.
      </p>
      {roles.vision && references.length > 0 && (
        <label>
          Reference photo{" "}
          <select
            className="pill"
            value={reference}
            disabled={busy}
            onChange={(event) => setReference(event.target.value)}
          >
            <option value="">None</option>
            {references.map((photo, index) => (
              <option key={photo.id} value={photo.id}>
                Reference {index + 1}
              </option>
            ))}
          </select>
        </label>
      )}
      {reference && (
        <p className="text-sm">
          {roles.vision?.provider} · {roles.vision?.model} receives this photo and request for
          identification. Its description goes to the chat model.
        </p>
      )}
      <div className="flex items-center gap-2 rounded-3xl bg-white py-2 pr-2 pl-5">
        <input
          name="request"
          className="min-w-0 grow py-2"
          aria-label="Describe a change"
          placeholder="Paint the north wall sage green"
          maxLength={2000}
          required
          disabled={busy}
        />
        <button type="submit" className="pill bg-ink text-white" disabled={busy}>
          {busy ? "Saving…" : "Send"}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-accent-pressed">
          {error}
        </p>
      )}
    </form>
  );
}
