-- What an encrypted account keeps. The server never holds a key: `sealed` and `file` open only on
-- a device the person unlocked.
CREATE TABLE encrypted_records (
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    version    integer NOT NULL DEFAULT 1 CHECK (version > 0),
    id         uuid NOT NULL,
    owner_id   uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    home_id    uuid NOT NULL,
    kind       text NOT NULL CHECK (kind IN ('home', 'option', 'photo', 'view')),
    kid        text NOT NULL,
    sealed     text NOT NULL,
    file       bytea,
    PRIMARY KEY (owner_id, id),
    FOREIGN KEY (owner_id, home_id) REFERENCES encrypted_records(owner_id, id) ON DELETE CASCADE,
    CHECK ((kind = 'home') = (id = home_id)),
    CHECK ((kind IN ('photo', 'view')) = (file IS NOT NULL))
);
CREATE INDEX encrypted_records_by_home ON encrypted_records (owner_id, home_id);

-- An account that is turning encryption off. Its sealed records stay as they are until the row
-- goes, and its projects are copies of them.
CREATE TABLE encryption_endings (
    created_at timestamptz NOT NULL DEFAULT now(),
    owner_id   uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    copied     boolean NOT NULL DEFAULT false
);
