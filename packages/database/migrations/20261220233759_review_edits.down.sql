DELETE FROM design_options WHERE pending;
ALTER TABLE design_options DROP COLUMN pending;
