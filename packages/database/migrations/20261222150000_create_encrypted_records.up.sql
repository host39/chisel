-- All accounts use the same sealed format. Starting over removes the entire old keyspace.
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
    FOREIGN KEY (owner_id) REFERENCES auth.vaults(user_id) ON DELETE CASCADE,
    FOREIGN KEY (owner_id, home_id) REFERENCES encrypted_records(owner_id, id) ON DELETE CASCADE,
    CHECK ((kind = 'home') = (id = home_id)),
    CHECK ((kind IN ('photo', 'view')) = (file IS NOT NULL))
);
CREATE INDEX encrypted_records_by_home ON encrypted_records (owner_id, home_id);
