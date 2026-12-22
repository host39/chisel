import type { Recipient } from "@chisel/contracts";
import { PageTitle } from "@web/components/Layout/PageTitle";
import { recipientName, useRecipients } from "@web/components/Recipients";
import { isAndroidClient } from "@web/config";
import { useEncryption } from "@web/encryption/context";
import { EncryptionSettings } from "@web/encryption/EncryptionSettings";
import { accents } from "@web/routes/home/accent";
import { useLibrary } from "@web/routes/home/Library";
import { Navigation } from "@web/routes/home/Navigation";
import type { ReactNode } from "react";

function Chapter({
  number,
  title,
  about,
  children,
}: {
  number: string;
  title: string;
  about: string;
  children: ReactNode;
}) {
  return (
    <section className="chapter">
      <header>
        <p className="eyebrow text-muted mb-2">{number}</p>
        <h2 className="home-title">{title}</h2>
        <p className="caption mt-2 max-w-64">{about}</p>
      </header>
      <div>{children}</div>
    </section>
  );
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="row setting flex-wrap">
      <span className="font-medium">{label}</span>
      <span className="text-muted wrap-anywhere">{children}</span>
    </div>
  );
}

function names(...recipients: (Recipient | null | undefined)[]) {
  const known = new Set(recipients.flatMap((item) => (item ? [recipientName(item)] : [])));
  return known.size ? [...known].join(", ") : "Nobody";
}

export function Settings() {
  const { account, accent, setAccent } = useLibrary();
  const roles = useRecipients();
  const { session, store } = useEncryption();
  const jobs = [
    ["Conversation", roles?.chat],
    ["Floor Plans And Your Photos", roles?.vision],
    ["AI Photos Of Your Home", roles?.image],
  ] as const;
  return (
    <>
      <PageTitle page="Settings" />
      <Navigation back="Your Homes" />
      <h1 className="display my-6 sm:my-12">Settings</h1>
      <Chapter
        number="01"
        title="AI Connections"
        about="Chisel runs no AI itself. The person who runs this server chooses the connection for each job."
      >
        {jobs.map(([job, recipient]) => (
          <div className="row setting" key={job}>
            <span>
              <strong className="block font-medium">{job}</strong>
              <span className="caption">
                {recipient ? recipientName(recipient) : "No model chosen on this server"}
              </span>
            </span>
            <span className={recipient ? "text-ready" : "text-muted"}>
              {recipient ? "On" : "Off"}
            </span>
          </div>
        ))}
      </Chapter>
      <Chapter
        number="02"
        title="Your Home Data"
        about="Who receives your plans and photos. Nothing leaves this server until you ask for it."
      >
        <Line label="Floor Plans">{names(roles?.vision)}</Line>
        <Line label="Your Photos">{names(roles?.vision, roles?.image)}</Line>
        <Line label="Your Requests And Notes">{names(roles?.chat)}</Line>
        <Line label="Pictures Of Your Rooms">{names(roles?.image)}</Line>
        <Line label="Outside Assistants">
          {store ? "Off while encryption is on" : "Connect with your Chisel account over MCP"}
        </Line>
        <Line label="Delete Uploads With The Home">Always</Line>
      </Chapter>
      {session?.offered && (
        <Chapter
          number="03"
          title="Encryption"
          about="For the whole account, on every device. Your sign-in stays the same."
        >
          <EncryptionSettings />
        </Chapter>
      )}
      <Chapter
        number={session?.offered ? "04" : "03"}
        title="Appearance"
        about={isAndroidClient ? "Until you close the app." : "Saved in this browser."}
      >
        <div className="row setting flex-wrap">
          <span className="font-medium">Accent Color</span>
          <div className="flex flex-wrap gap-1">
            {accents.map(([label, value]) => (
              <button
                type="button"
                key={label}
                title={label}
                aria-label={label}
                aria-pressed={accent === value}
                className="color-choice"
                onClick={() => setAccent(value)}
              >
                <span style={{ backgroundColor: value }} />
              </button>
            ))}
          </div>
        </div>
      </Chapter>
      {account.name && (
        <Chapter
          number={session?.offered ? "05" : "04"}
          title="Account"
          about="Your session on this server."
        >
          <div className="row setting">
            <span className="font-medium">{account.name}</span>
            <button
              type="button"
              className="small-btn"
              disabled={account.busy}
              onClick={account.logout}
            >
              Sign Out
            </button>
          </div>
        </Chapter>
      )}
    </>
  );
}
