CREATE TABLE projects (
    updated_at timestamptz NOT NULL DEFAULT now(),
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    -- Only the explicit local bypass may use the anonymous namespace.
    owner_id uuid REFERENCES auth.users(id) ON DELETE CASCADE,
    archived boolean NOT NULL DEFAULT false,
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
    context text NOT NULL CHECK (char_length(context) <= 4000)
);
CREATE INDEX projects_by_owner ON projects (owner_id, updated_at DESC, id);
