ALTER TABLE play_quota_runs ADD COLUMN active_ms bigint CHECK (active_ms >= 0);
ALTER TABLE play_quota_runs ADD COLUMN activated_at timestamptz;

UPDATE play_quota_runs SET activated_at=accounted_at WHERE state IN ('active','finished');

ALTER TABLE play_quota_runs DROP CONSTRAINT play_quota_runs_game_session_id_key;
CREATE UNIQUE INDEX play_quota_runs_session_pending_idx ON play_quota_runs(game_session_id)
 WHERE state IN ('active','paused','finished');
