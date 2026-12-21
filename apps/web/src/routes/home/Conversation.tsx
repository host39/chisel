import type { AiCapabilities, OptionResponse, PhotoResponse } from "@chisel/contracts";
import { editOption } from "@web/api/routes/design";
import { Icon } from "@web/components/Studio";
import { Composer } from "@web/routes/home/EditDraft";
import { type SubmitEvent, useContext, useEffect, useRef, useState } from "react";

type Props = {
  project: string;
  option: OptionResponse;
  roles: AiCapabilities;
  room: number;
  references: PhotoResponse[];
  save: () => void;
};
type Exchange = { id: string; room: string; request: string; response: string };

export function Conversation({ project, option, roles, room, references, save }: Props) {
  const composer = useContext(Composer);
  const [reference, attach] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [messages, record] = useState<Exchange[]>([]);
  const [open, expand] = useState(false);
  const history = useRef<HTMLElement>(null);
  useEffect(() => {
    if (open && window.matchMedia("(max-width: 900px)").matches)
      history.current?.scrollIntoView({ block: "center" });
  }, [open]);
  const target = option.layout.rooms[room];
  const photo = references.find((file) => file.id === reference);
  async function send(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const instruction = String(new FormData(form).get("request")).trim();
    if (!target || !instruction || busy) return;
    setError("");
    setBusy(true);
    try {
      const next = await editOption(project, option.id, {
        room,
        instruction,
        reference: photo?.id ?? null,
      });
      record((previous) => [
        { id: next.id, room: target.name, request: instruction, response: next.summary },
        ...previous,
      ]);
      save();
      form.reset();
      attach("");
      expand(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn’t propose your edit.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {open && (
        <section ref={history} aria-label="Conversation" className="history">
          <header className="row">
            <h2 className="home-title">Conversation</h2>
            <button
              className="round"
              type="button"
              aria-label="Close conversation"
              onClick={() => expand(false)}
            >
              <Icon name="close" />
            </button>
          </header>
          <p className="caption">Requests in this workspace session, newest first</p>
          {!messages.length && (
            <p className="setting">
              Select a room and describe one change. Review the proposal before you save a new
              option.
            </p>
          )}
          {messages.map((entry) => (
            <article className="setting" key={entry.id}>
              <p className="eyebrow">{entry.room}</p>
              <p className="chat-line">{entry.request}</p>
              <p>{entry.response}</p>
            </article>
          ))}
        </section>
      )}
      <form className="conversation" onSubmit={send}>
        {target && (
          <div className="disclosure">
            <div className="row flex-wrap">
              <strong className="truncate">Change {target.name}</strong>
              {roles.vision && references.length > 0 && (
                <label>
                  Reference photo{" "}
                  <select
                    value={photo?.id ?? ""}
                    disabled={busy}
                    onChange={(event) => attach(event.target.value)}
                    className="small-btn"
                  >
                    <option value="">None</option>
                    {references.map((file, i) => (
                      <option key={file.id} value={file.id}>
                        Reference {i + 1}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <p>
              {roles.chat?.provider} · {roles.chat?.model} receives your request, notes, room layout
              and changes.
            </p>
            {photo && (
              <p>
                {roles.vision?.provider} · {roles.vision?.model} receives this photo and request for
                identification. Its description goes to the chat model.
              </p>
            )}
          </div>
        )}
        {error && (
          <p className="notice" role="alert">
            {error}
          </p>
        )}
        <div className="prompt">
          <button
            type="button"
            className="icon-btn"
            aria-expanded={open}
            aria-label="Show conversation"
            onClick={() => expand(!open)}
          >
            <Icon name="chat" />
          </button>
          <input
            name="request"
            ref={composer}
            data-room={target?.name}
            className="min-w-0 grow py-2"
            aria-label="Describe a change"
            placeholder={target ? "Describe a change" : "Select a room to make a change"}
            maxLength={2000}
            required
            disabled={!target || busy}
          />
          <button
            type="submit"
            className="round bg-ink text-white"
            aria-label="Send"
            disabled={!target || busy}
          >
            {busy ? (
              <span role="status" className="text-sm">
                …
              </span>
            ) : (
              <Icon name="send" />
            )}
          </button>
        </div>
      </form>
    </>
  );
}
