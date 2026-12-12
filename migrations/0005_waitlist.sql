-- Teams registered after the 20 slots fill wait here (reserve = 1) and are promoted in id order.
ALTER TABLE teams ADD COLUMN reserve INTEGER NOT NULL DEFAULT 0;
