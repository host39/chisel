CREATE TABLE room_views (
    created_at      timestamptz NOT NULL DEFAULT now(),
    -- Names the picture on a device when the account is encrypted.
    id              uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
    room            integer NOT NULL CHECK (room BETWEEN 0 AND 59),
    option_id       uuid NOT NULL REFERENCES design_options(id) ON DELETE CASCADE,
    side            text NOT NULL CHECK (side IN ('north', 'east', 'south', 'west')),
    provider        text NOT NULL,
    requested_model text NOT NULL,
    served_model    text,
    content         bytea NOT NULL,
    PRIMARY KEY (option_id, room, side)
);
