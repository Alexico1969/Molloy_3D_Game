-- Code Rooms leaderboard table.
-- Run this once in phpMyAdmin: select your database, open the "SQL" tab, paste this, click "Go".

CREATE TABLE IF NOT EXISTS scores (
  id              INT UNSIGNED      NOT NULL AUTO_INCREMENT,
  name            VARCHAR(24)       NOT NULL,              -- as typed by the player
  name_key        VARCHAR(24)       NOT NULL,              -- lower-case name, so "Ana" and "ana" count as one player
  rooms_completed SMALLINT UNSIGNED NOT NULL,
  total_rooms     SMALLINT UNSIGNED NOT NULL,
  total_ms        INT UNSIGNED      NOT NULL,              -- time on the completed rooms, in milliseconds
  finished        TINYINT(1)        NOT NULL DEFAULT 0,    -- 1 = completed every room
  created_at      TIMESTAMP         NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY best_run (name_key, rooms_completed, total_ms)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
