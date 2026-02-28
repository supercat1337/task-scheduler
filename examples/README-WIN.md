# Testing Example Tasks

This guide shows how to test each example task using the CLI and the running scheduler.

## Prerequisites

- Have the project installed (via `npm link` or `npm install -g`)
- Ensure you're in the project root directory (where `scheduler.db` will be created)
- **Windows users**: Use Command Prompt (cmd) and write commands in **one line** (do not use backslash `\` for line continuation). In PowerShell, you can also use one-line commands; backticks are not needed.

## 1. Simple Task

Add the task (one line for cross-platform compatibility):

```bash
task-scheduler task add --name "Simple" --cron "* * * * *" --script "./examples/simple-task.js" --type parallel --timeout 5000 --max-concurrent 2 --enabled
```

Start the scheduler (in a separate terminal or background):

```bash
task-scheduler start
```

Watch the logs. Every minute the task should run, and you'll see output in the console.

Check runs:

```bash
task-scheduler run list --task-id 1
```

## 2. Heartbeat Task

Add the task:

```bash
task-scheduler task add --name "Heartbeat" --cron "*/2 * * * *" --script "./examples/heartbeat-task.js" --type exclusive --timeout 120000 --max-concurrent 1 --enabled
```

Start the scheduler. The task runs every 2 minutes and lasts 60 seconds, sending heartbeats every 10 seconds. If heartbeat monitoring is enabled in the scheduler (currently not implemented in this version), it would detect missing heartbeats after 30 seconds and kill the task. For now, just observe the logs.

Check runs:

```bash
task-scheduler run list --task-id 2
```

## 3. Backup Task (with config)

This task expects configuration parameters. Since the CLI doesn't yet support setting `defaultConfig`, we'll create a simple config file and then update the task manually via SQLite (or you can modify the script to use defaults).

**Option A: Using SQLite directly**

Add the task first:

```bash
task-scheduler task add --name "Backup" --cron "0 3 * * *" --script "./examples/backup-task.js" --type exclusive --timeout 3600000 --max-concurrent 1 --enabled
```

Then open the database and update `defaultConfig`. Use `sqlite3` command-line tool (available on Windows via [SQLite download](https://www.sqlite.org/download.html) or via WSL). Example:

```bash
sqlite3 scheduler.db
UPDATE tasks SET defaultConfig = '{"source": "C:/path/to/source", "dest": "C:/path/to/backup", "compress": true}' WHERE id = 3;
.exit
```

**Option B: Modify the script to use hardcoded defaults (for testing)**

Edit `examples/backup-task.js` and add default config at the top:

```javascript
const defaultConfig = {
  source: './test-source',
  dest: './test-backup',
  compress: false
};
// then merge with received config
```

Then add the task as above.

After setting up, start the scheduler. It will run at 3 AM, or you can manually trigger it by temporarily changing the cron to `* * * * *` and restarting the scheduler.

## 4. Error Task

Add the task:

```bash
task-scheduler task add --name "Error" --cron "* * * * *" --script "./examples/error-task.js" --type parallel --timeout 5000 --max-concurrent 1 --enabled
```

Start the scheduler. Every minute the task will fail, and the run record will show `error` status.

Check runs:

```bash
task-scheduler run list --task-id 4
```

## Manual Testing Without Scheduler

You can also run any task directly with Node to verify its behaviour:

```bash
node --input-type=module -e "import run from './examples/backup-task.js'; run({ source: './test', dest: './backup' }).catch(console.error)"
```

Or create a small wrapper that passes a config file.

## Cleaning Up

To remove tasks:

```bash
task-scheduler task delete 1
task-scheduler task delete 2
task-scheduler task delete 3
task-scheduler task delete 4
```

Use `-f` to skip confirmation, e.g. `task-scheduler task delete 1 -f`.

Stop the scheduler with Ctrl+C.