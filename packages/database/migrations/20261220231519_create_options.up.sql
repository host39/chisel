CREATE TABLE design_options (
    created_at  timestamptz NOT NULL DEFAULT now(),
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id  uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    parent_id   uuid,
    -- A suggested change that nobody accepted yet.
    pending     boolean NOT NULL DEFAULT false,
    author      text NOT NULL DEFAULT 'plan'
        CHECK (author IN ('plan', 'conversation', 'assistant', 'sample')),
    summary     text NOT NULL,
    -- The person's own words, kept only for changes asked for in the conversation.
    request     text CHECK (char_length(request) <= 2000),
    model       jsonb NOT NULL,
    UNIQUE (project_id, id),
    FOREIGN KEY (project_id, parent_id) REFERENCES design_options(project_id, id)
);
CREATE INDEX designs_by_project ON design_options (project_id, created_at DESC);
-- The option a person chose to keep. The newest option stands in while there is none.
ALTER TABLE projects ADD COLUMN kept_option uuid REFERENCES design_options(id) ON DELETE SET NULL;
