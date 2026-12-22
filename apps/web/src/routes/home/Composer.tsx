import type { AiCapabilities, HomeOption, PhotoResponse, RoomDto } from "@chisel/contracts";
import { editOption } from "@web/api/routes/design";
import { useHotkeys } from "@web/components/hotkeys";
import { Photo } from "@web/components/Photo";
import { recipientName, useRecipients } from "@web/components/Recipients";
import { Icon, Panel } from "@web/components/Studio";
import { useHome } from "@web/routes/home/home";
import { namedRoom } from "@web/routes/home/options";
import { Picker } from "@web/routes/home/Upload";
import { type RefObject, useState } from "react";

type ComposerProps = {
  option: HomeOption;
  field: RefObject<HTMLInputElement | null>;
  picking: boolean;
  pick: (open: boolean) => void;
  /** Opens the conversation, when this is not already inside it. */
  converse?: () => void;
  proposed: (draft: HomeOption) => void;
};

export function Composer({ option, field, picking, pick, converse, proposed }: ComposerProps) {
  const { home, references, room, draft, write, reference, attach } = useHome();
  const roles = useRecipients();
  const [busy, setBusy] = useState(false);
  const [asking, ask] = useState(false);
  const [error, setError] = useState("");
  const { rooms } = option.layout;
  const blocked = busy || !draft.trim();
  const photo = references.find((file) => file.id === reference);
  const named = namedRoom(draft, rooms);
  const target = named >= 0 ? named : room;
  useHotkeys({ "Ctrl+u": () => roles?.vision && !busy && pick(true) });

  if (!roles?.chat)
    return roles ? (
      <p className="caption conversation-off">
        Changes by conversation are off. This server has no AI connection for them.
      </p>
    ) : null;

  async function send(target: number) {
    const instruction = draft.trim();
    if (blocked) return;
    if (target < 0) {
      ask(true);
      return;
    }
    ask(false);
    setError("");
    setBusy(true);
    try {
      const next = await editOption(home.id, option.id, {
        room: target,
        instruction,
        reference: photo?.id ?? null,
      });
      write("");
      attach(undefined);
      proposed(next);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Couldn’t prepare this change.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="composer"
      onSubmit={(event) => {
        event.preventDefault();
        void send(target);
      }}
    >
      {asking && target < 0 && <RoomQuestion rooms={rooms} choose={send} />}
      {error && (
        <p className="card notice" role="alert">
          {error}
        </p>
      )}
      {photo && <Attached photo={photo} />}
      <div className="prompt">
        <button
          type="button"
          className="icon-btn"
          aria-label="Add A Photo"
          title={roles.vision ? "Add A Photo" : "This server has no AI connection for photos"}
          disabled={!roles.vision || busy}
          onClick={() => pick(true)}
        >
          <Icon name="photo" />
        </button>
        <input
          ref={field}
          className="min-w-0 grow py-2"
          aria-label="Describe a change"
          placeholder={busy ? "Preparing the change…" : placeholder(rooms[target]?.name)}
          maxLength={2000}
          disabled={busy}
          value={draft}
          onChange={(event) => write(event.target.value)}
        />
        {converse && (
          <button
            type="button"
            className="icon-btn"
            aria-label="Show Conversation"
            title="Show Conversation"
            onClick={converse}
          >
            <Icon name="chat" />
          </button>
        )}
        <button type="submit" className="round send" aria-label="Send" disabled={blocked}>
          {busy ? (
            <span className="working" role="status" aria-label="Working" />
          ) : (
            <Icon name="send" />
          )}
        </button>
      </div>
      <Recipient roles={roles} draft={draft} photo={photo} room={rooms[target]?.name} />
      {picking && <PhotoPicker close={() => pick(false)} />}
    </form>
  );
}

function RoomQuestion({
  rooms,
  choose,
}: {
  rooms: RoomDto[];
  choose: (room: number) => Promise<void>;
}) {
  return (
    <fieldset className="card">
      <legend className="sr-only">Which room?</legend>
      <p className="mb-2">Which room is this for?</p>
      <div className="flex flex-wrap gap-2">
        {rooms.map((item, index) => (
          <button
            type="button"
            className="pill"
            key={`${item.x}-${item.y}`}
            onClick={() => choose(index)}
          >
            {item.name}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Attached({ photo }: { photo: PhotoResponse }) {
  const { home, attach } = useHome();
  return (
    <div className="card row">
      <span className="thumbnail">
        <Photo project={home.id} id={photo.id} label="" />
      </span>
      <span className="grow">Using your photo. Say what it is and where it goes.</span>
      <button
        type="button"
        className="icon-btn"
        aria-label="Leave The Photo Out"
        onClick={() => attach(undefined)}
      >
        <Icon name="close" />
      </button>
    </div>
  );
}

function placeholder(room?: string) {
  return room ? `Change something in ${room}` : "Describe a change, like “paint the hall sage”";
}

/** Says who gets what, as soon as there is something to send. */
function Recipient({
  roles,
  draft,
  photo,
  room,
}: {
  roles: AiCapabilities;
  draft: string;
  photo?: PhotoResponse;
  room?: string;
}) {
  if (!draft && !photo) return null;
  return (
    <p className="recipient">
      {room && <strong>{room} · </strong>}
      {roles.chat && recipientName(roles.chat)} receives your request, your notes and this room’s
      layout.
      {photo &&
        roles.vision &&
        ` ${recipientName(roles.vision)} receives the photo to identify the object.`}
    </p>
  );
}

function PhotoPicker({ close }: { close: () => void }) {
  const { home, references, upload, attach, busy } = useHome();
  return (
    <Panel title="Add A Photo" close={close}>
      <Picker
        purpose="reference"
        busy={busy}
        upload={async (file) => {
          const photo = await upload(file, "reference");
          if (!photo) return;
          attach(photo.id);
          close();
        }}
      />
      {references.length > 0 && (
        <>
          <h3 className="eyebrow text-muted mt-6 mb-3">From Your Mood Board</h3>
          <div className="photo-row">
            {references.map((file, index) => (
              <button
                key={file.id}
                type="button"
                aria-label={`Photo ${index + 1}`}
                onClick={() => {
                  attach(file.id);
                  close();
                }}
              >
                <Photo project={home.id} id={file.id} label="" />
              </button>
            ))}
          </div>
        </>
      )}
    </Panel>
  );
}
