// @ts-check

import express from 'express';

/**
 * @param {import('../db/manager.js').DatabaseManager} db
 * @returns {express.Express}
 */
export function createApi(db) {
    const app = express();
    app.use(express.json());

    // Health check
    app.get('/api/health', (req, res) => {
        res.json({ status: 'ok' });
    });

    // --- Task routes ---
    app.get('/api/tasks', (req, res) => {
        try {
            const tasks = db.getAllTasks();
            res.json(tasks);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.get('/api/tasks/:id', (req, res) => {
        try {
            const id = parseInt(req.params.id, 10);
            const task = db.getTask(id);
            if (!task) {
                return res.status(404).json({ error: 'Task not found' });
            }
            res.json(task);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    app.post('/api/tasks', (req, res) => {
        try {
            // req.body должен соответствовать TaskCreateInput (кроме полей, которые генерируются автоматически)
            const id = db.createTask(req.body);
            res.status(201).json({ id });
        } catch (err) {
            res.status(400).json({ error: err.message });
        }
    });

    app.patch('/api/tasks/:id', (req, res) => {
        try {
            const id = parseInt(req.params.id, 10);
            const updated = db.updateTask(id, req.body);
            if (!updated) {
                return res.status(404).json({ error: 'Task not found' });
            }
            res.json({ success: true });
        } catch (err) {
            res.status(400).json({ error: err.message });
        }
    });

    app.delete('/api/tasks/:id', (req, res) => {
        try {
            const id = parseInt(req.params.id, 10);
            const deleted = db.deleteTask(id);
            if (!deleted) {
                return res.status(404).json({ error: 'Task not found' });
            }
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // --- Run routes ---
    app.get('/api/tasks/:taskId/runs', (req, res) => {
        try {
            const taskId = parseInt(req.params.taskId, 10);
            const limit = req.query.limit ? parseInt(req.query.limit, 10) : undefined;
            const runs = db.getRunsByTask(taskId, limit);
            res.json(runs);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    // (Опционально) получить конкретный run
    app.get('/api/runs/:id', (req, res) => {
        try {
            const runId = parseInt(req.params.id, 10);
            const run = db.getRun(runId);
            if (!run) {
                return res.status(404).json({ error: 'Run not found' });
            }
            res.json(run);
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    return app;
}