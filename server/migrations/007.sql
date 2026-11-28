ALTER TABLE game_sessions ADD COLUMN play_quota_required boolean NOT NULL DEFAULT false;

CREATE TABLE play_quota_runs (
 id uuid PRIMARY KEY,
 user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 game_session_id uuid UNIQUE REFERENCES game_sessions(id) ON DELETE CASCADE,
 state text NOT NULL CHECK (state IN ('active','paused','finished','abandoned','replaced')),
 sequence bigint NOT NULL,
 accounted_at timestamptz NOT NULL,
 lease_ends_at timestamptz NOT NULL
);

CREATE TABLE play_quotas (
 user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 limit_minutes integer NOT NULL DEFAULT 20 CHECK (limit_minutes BETWEEN 0 AND 1440),
 used_ms integer NOT NULL DEFAULT 0 CHECK (used_ms >= 0),
 window_ends_at timestamptz,
 current_run_id uuid REFERENCES play_quota_runs(id) ON DELETE SET NULL,
 revision integer NOT NULL DEFAULT 1
);
