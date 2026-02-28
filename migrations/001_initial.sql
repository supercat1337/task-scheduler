-- Tasks table
CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  cron TEXT NOT NULL,
  manualOnly INTEGER NOT NULL DEFAULT 0,
  scriptPath TEXT NOT NULL,
  type TEXT CHECK(type IN ('parallel', 'exclusive')) NOT NULL,
  timeout INTEGER NOT NULL DEFAULT 0,
  maxConcurrent INTEGER NOT NULL DEFAULT 1,
  minInterval INTEGER NOT NULL DEFAULT 0,
  overlapPolicy TEXT CHECK(overlapPolicy IN ('skip', 'queue')) NOT NULL DEFAULT 'skip',
  enabled INTEGER NOT NULL DEFAULT 1,
  configSchema TEXT, -- JSON string (optional)
  defaultConfig TEXT, -- JSON string (optional)
  note TEXT, -- Optional description or note
  createdAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  lastRunAt DATETIME
);

-- Runs table
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  taskId INTEGER NOT NULL,
  startedAt DATETIME DEFAULT CURRENT_TIMESTAMP,
  finishedAt DATETIME,
  status TEXT CHECK(status IN ('running', 'success', 'error', 'timeout', 'killed', 'skipped', 'orphaned')) NOT NULL DEFAULT 'running',
  exitCode INTEGER,
  output TEXT, -- path to log file or short output
  config TEXT, -- JSON string with actual config used
  pid INTEGER, 
  FOREIGN KEY (taskId) REFERENCES tasks (id) ON DELETE CASCADE
);

-- Indexes
CREATE INDEX idx_tasks_enabled ON tasks(enabled);
CREATE INDEX idx_runs_taskId ON runs(taskId);
CREATE INDEX idx_runs_status ON runs(status);