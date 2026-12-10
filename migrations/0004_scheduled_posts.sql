-- Discord messages the cron sends once send_at (unix seconds) has passed, e.g. lobby reminders.
CREATE TABLE scheduled_posts (
  id INTEGER PRIMARY KEY,
  channel_id TEXT NOT NULL,
  send_at INTEGER NOT NULL,
  content TEXT NOT NULL
);
