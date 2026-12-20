CREATE TABLE photos (
    created_at timestamptz NOT NULL DEFAULT now(),
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
    purpose    text NOT NULL CHECK (purpose IN ('plan', 'reference')),
    content    bytea NOT NULL CHECK (octet_length(content) BETWEEN 1 AND 12582912)
);
CREATE INDEX photos_by_project ON photos (project_id, created_at DESC);
CREATE UNIQUE INDEX one_plan_per_project ON photos (project_id) WHERE purpose = 'plan';
