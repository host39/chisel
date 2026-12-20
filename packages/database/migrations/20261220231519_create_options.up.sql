CREATE TABLE design_options (
    created_at  timestamptz NOT NULL DEFAULT now(),
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id  uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    parent_id   uuid,
    summary     text NOT NULL,
    model       jsonb NOT NULL,
    UNIQUE (project_id, id),
    FOREIGN KEY (project_id, parent_id) REFERENCES design_options(project_id, id)
);
CREATE INDEX designs_by_project ON design_options (project_id, created_at DESC);
