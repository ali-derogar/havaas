ALTER TABLE difficulty DROP CONSTRAINT difficulty_mode_check;
ALTER TABLE difficulty ADD CONSTRAINT difficulty_mode_check CHECK (mode IN ('adaptive','fixed','progressive'));

CREATE TABLE game_promotion_criteria (
 game_id text PRIMARY KEY,
 minimum_accuracy smallint NOT NULL DEFAULT 90 CHECK (minimum_accuracy BETWEEN 1 AND 100),
 minimum_recall smallint NOT NULL DEFAULT 85 CHECK (minimum_recall BETWEEN 1 AND 100),
 revision integer NOT NULL DEFAULT 1
);

INSERT INTO game_promotion_criteria (game_id)
VALUES ('hunt'),('ark'),('space'),('traffic'),('search'),('nback'),('stroop');
