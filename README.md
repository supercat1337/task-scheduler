# ⏰ Task Scheduler

A robust, production-ready task scheduler for Node.js applications with advanced queue management, heartbeat monitoring, and SQLite persistence.

---

## Why another scheduler?

While traditional cron is great for simple periodic tasks, it lacks:

- **Concurrency control** – prevent overlapping executions or limit parallel runs
- **Resource management** – separate light parallel tasks from heavy exclusive ones
- **Heartbeat monitoring** – detect hung processes even without timeouts
- **Execution logging** – track every run, exit codes, and output
- **Dynamic configuration** – add/update tasks without restarting

This scheduler fills those gaps with a simple, yet powerful, job queue system built on top of cron expressions.

---

## Features

- ⏰ **Cron-based scheduling** – standard cron expressions for each task  
- 🔀 **Two task types**:  
  - `parallel` – run concurrently with other parallel tasks (limited by a configurable pool)  
  - `exclusive` – runs alone, blocking all other tasks  
- 📊 **Per-task limits**:  
  - `maxConcurrent` – maximum simultaneous instances of the same task  
  - `minInterval` – minimum time between starts of the same task  
  - `overlapPolicy` – `skip` (ignore new trigger) or `queue` (wait for slot)  
- 💓 **Heartbeat support** – scripts can send periodic signals; if missing, task is killed  
- ⏱️ **Timeout control** – per-task timeout with graceful SIGTERM → SIGKILL fallback  
- 🗃️ **SQLite storage** – all tasks and run history are persisted  
- 🖥️ **Command-line interface** – manage tasks, view runs, start the daemon  
- 🌐 **REST API & Web UI** (planned) – separate applications for remote management  

---

## Installation

```bash
# Clone the repository
git clone https://github.com/supercat1337/task-scheduler.git
cd task-scheduler

# Install dependencies
npm install

# Link the package globally
npm link

# Now you can use the `task-scheduler` command from anywhere
task-scheduler --help
```

Or run directly via `npx` (if published) – but we'll assume local installation for now.

---

## Quick Start

### 1. Create a task script

```javascript
// examples/backup.js
export default async function run(config) {
    // config contains merged default + user config
    console.log(`Backing up from ${config.source} to ${config.dest}`);
    // Simulate long work
    await new Promise(resolve => setTimeout(resolve, 5000));
    console.log('Backup completed');
}
```

### 2. Add the task via CLI

```bash
# Interactive mode
npx task-scheduler task add

# Or non-interactive
npx task-scheduler task add \
  --name "Daily Backup" \
  --cron "0 2 * * *" \
  --script ./examples/backup.js \
  --type exclusive \
  --timeout 3600000 \
  --max-concurrent 1
```

### 3. Start the scheduler daemon

```bash
npx task-scheduler start --db ./scheduler.db
```

The daemon will now run your task every day at 2 AM.

### 4. View tasks and runs

```bash
# List all tasks
npx task-scheduler task list

# Show details of task 1 (including recent runs)
npx task-scheduler task show 1

# List runs for task 1
npx task-scheduler run list --task-id 1
```

---

## Task Configuration

Each task stored in the `tasks` table has the following fields:

| Field                     | Type     | Description                                        |
|---------------------------|----------|----------------------------------------------------|
| `id`                      | integer  | Auto-generated primary key                         |
| `name`                    | text     | Human-readable name                                |
| `cron`                    | text     | Standard cron expression                           |
| `scriptPath`              | text     | Absolute path to the Node.js script                |
| `type`                    | text     | `'parallel'` or `'exclusive'`                      |
| `timeout`                 | integer  | Timeout in milliseconds (0 = no timeout)           |
| `maxConcurrent`           | integer  | Max simultaneous instances of this task            |
| `minInterval`             | integer  | Minimum milliseconds between starts (0 = no limit) |
| `overlapPolicy`           | text     | `'skip'` or `'queue'`                              |
| `enabled`                 | integer  | 1 = active, 0 = disabled                           |
| `configSchema`            | text     | JSON Schema for validation (optional)              |
| `defaultConfig`           | text     | Default configuration as JSON                      |
| `lastRunAt`               | datetime | Last time the task was triggered                   |
| `createdAt` / `updatedAt` | datetime | Timestamps                                         |

---

## Writing Task Scripts

Scripts are standard Node.js modules (ESM). They receive a configuration object via a JSON file passed as the first command-line argument.

### Simple script (no heartbeat)

```javascript
// simple-task.js
import fs from 'fs/promises';

export default async function run(config) {
    const { file, content } = config;
    await fs.writeFile(file, content);
    console.log(`Written to ${file}`);
}
```

### Script with heartbeat

```javascript
// long-task.js
export default async function run(config) {
    // Start heartbeat every 30 seconds
    const heartbeat = setInterval(() => {
        if (process.send) {
            process.send({ type: 'heartbeat' });
        }
    }, 30000);
    // Ensure heartbeat doesn't keep process alive
    heartbeat.unref();

    try {
        // Do long work, occasionally sending progress (optional)
        for (let i = 0; i < 10; i++) {
            await new Promise(r => setTimeout(r, 60000)); // 1 minute work
            console.log(`Progress ${i + 1}/10`);
        }
    } finally {
        clearInterval(heartbeat);
    }
}
```

> **Note:** Heartbeat is only monitored if the task has `heartbeatInterval` and `heartbeatTimeout` configured (currently not in DB schema – can be added later or via config).

---

## CLI Reference

### Global options

All commands accept `--db <path>` to specify the SQLite database file (default: `scheduler.db`).

### `start`

Start the scheduler daemon.

```bash
task-scheduler start [options]
```

**Options:**

- `--concurrency <number>` – max parallel tasks (default: 4)
- `--temp-dir <path>` – directory for temporary config files (default: system temp)
- `--check-interval <ms>` – how often to check for due tasks (default: 10000)

### `task add`

Add a new task (interactive if arguments missing).

```bash
task-scheduler task add [options]
```

**Options:**

- `-n, --name <name>`
- `-c, --cron <expression>`
- `-s, --script <path>`
- `-t, --type <parallel|exclusive>`
- `--timeout <ms>`
- `--max-concurrent <number>`
- `--min-interval <ms>`
- `--overlap-policy <skip|queue>`
- `--[no-]enabled`

### `task list`

List all tasks in a table.

```bash
task-scheduler task list
```

### `task show <id>`

Show detailed task information and recent runs.

### `task update <id> [options]`

Update specific fields of a task (same options as `add`).

### `task delete <id>`

Delete a task (confirmation required unless `-f`).

### `task enable <id>` / `task disable <id>`

Enable or disable a task.

### `run list --task-id <id> [--limit <n>]`

List recent runs for a task.

---

## Architecture Overview

The scheduler consists of several components:

- **DatabaseManager** – SQLite abstraction with migrations
- **ProcessRunner** – spawns child processes, handles timeouts and heartbeat
- **JobQueue** – manages concurrency, exclusive mode, and per-task limits using `p-queue`
- **Scheduler** – polls enabled tasks and enqueues due ones based on cron
- **CLI** – user interface for management and daemon control

---

## Example Tasks

The `examples/` folder contains ready-to-use task scripts demonstrating various features.

### Simple Task

`examples/simple-task.js` – logs config and exits after 2 seconds.

```bash
task-scheduler task add --name "Simple" --cron "* * * * *" --script ./examples/simple-task.js --type parallel --timeout 5000
```

### Heartbeat Task

`examples/heartbeat-task.js` – runs for 60 seconds, sending heartbeat every 10 seconds. Configure heartbeat monitoring in the scheduler (if supported) to kill the task if heartbeat stops.

```bash
task-scheduler task add --name "Heartbeat" --cron "*/5 * * * *" --script ./examples/heartbeat-task.js --type exclusive --timeout 120000
```

### Backup Task with Config

`examples/backup-task.js` – expects `source` and `dest` in config, optionally `compress`. You can set default config when adding the task (though CLI currently doesn't support config input; you'd need to update DB manually or extend CLI).

```bash
task-scheduler task add --name "Backup" --cron "0 2 * * *" --script ./examples/backup-task.js --type exclusive --timeout 3600000
```

### Error Task

`examples/error-task.js` – always throws an error to test error handling.

```bash
task-scheduler task add --name "Error" --cron "* * * * *" --script ./examples/error-task.js --type parallel --timeout 5000
```

After adding any task, start the daemon:

```bash
task-scheduler start
```

Monitor runs with:

```bash
task-scheduler run list --task-id 1
```

These examples are also useful for testing and understanding the system.

---

## HTTP API

The scheduler service can optionally start an HTTP server that provides a RESTful API for managing tasks and viewing runs. This is useful for integrating with a web UI or other external tools.

### Enabling the API

When starting the daemon with `task-scheduler start`, you can specify the API port:

```bash
task-scheduler start --api-port 3000
```

To disable the API (if it was enabled by default), use `--no-api`.

### API Endpoints

All endpoints return JSON. Errors are returned with appropriate HTTP status codes and a JSON object containing an `error` field.

#### Health Check

```
GET /api/health
```

**Response:**

```json
{ "status": "ok" }
```

#### Tasks

##### List all tasks

```
GET /api/tasks
```

**Response:** array of [Task](#task-object) objects.

##### Get a single task

```
GET /api/tasks/:id
```

**Response:** a [Task](#task-object) object.

##### Create a new task

```
POST /api/tasks
```

**Request body** (all fields optional except those marked required):

- `name` (string, required)
- `cron` (string, required) – cron expression, ignored if `manualOnly` is true
- `scriptPath` (string, required)
- `type` (string, required) – `"parallel"` or `"exclusive"`
- `timeout` (number, default 0)
- `maxConcurrent` (number, default 1)
- `minInterval` (number, default 0)
- `overlapPolicy` (string, default `"skip"`) – `"skip"` or `"queue"`
- `enabled` (number, default 1) – `1` or `0`
- `configSchema` (object or null, default null)
- `defaultConfig` (object or null, default null)
- `note` (string or null, default null)
- `manualOnly` (number, default 0) – `1` means the task will never be automatically scheduled (can only be run manually)

**Response:** `{ "id": number }` with HTTP 201.

##### Update a task

```
PATCH /api/tasks/:id
```

**Request body:** any subset of the fields from [create](#create-a-new-task). The fields `id`, `createdAt`, `updatedAt`, `lastRunAt` are ignored.

**Response:** `{ "success": true }` with HTTP 200.

##### Delete a task

```
DELETE /api/tasks/:id
```

**Response:** `{ "success": true }` with HTTP 200.

##### Manually run a task

```
POST /api/tasks/:id/run
```

**Optional request body:** a configuration object to merge with the task's `defaultConfig`.

**Response:** `{ "runId": number }` with HTTP 202. The task will be enqueued for execution.

#### Runs

##### Get a specific run

```
GET /api/runs/:id
```

**Response:** a [Run](#run-object) object.

##### List runs for a task

```
GET /api/tasks/:taskId/runs?limit=20
```

**Query parameter:**

- `limit` (optional, default 20) – maximum number of runs to return.

**Response:** array of [Run](#run-object) objects, most recent first.

### Data Objects

#### Task Object

```json
{
    "id": 1,
    "name": "Daily Backup",
    "cron": "0 2 * * *",
    "scriptPath": "/path/to/backup.js",
    "type": "exclusive",
    "timeout": 3600000,
    "maxConcurrent": 1,
    "minInterval": 0,
    "overlapPolicy": "skip",
    "enabled": 1,
    "configSchema": null,
    "defaultConfig": { "source": "/data", "dest": "/backup" },
    "note": "Backup job",
    "manualOnly": 0,
    "lastRunAt": "2025-03-01T02:00:00Z",
    "createdAt": "2025-01-01T00:00:00Z",
    "updatedAt": "2025-01-01T00:00:00Z"
}
```

#### Run Object

```json
{
    "id": 100,
    "taskId": 1,
    "startedAt": "2025-03-01T02:00:00Z",
    "finishedAt": "2025-03-01T02:05:00Z",
    "status": "success",
    "exitCode": 0,
    "output": "Backup completed",
    "config": { "source": "/data", "dest": "/backup" },
    "pid": 12345
}
```

### CORS

The API server is configured to accept cross-origin requests (CORS enabled) so that a web client hosted on a different origin can interact with it.

---

## License

MIT