import { DatabaseSync } from 'node:sqlite';
import { closeSync, openSync } from 'node:fs';
import { emptyWorkspace, feedbackOperation, InputError, migrateWorkspace, mutate, previewImport, workspaceSchemaVersion } from './model.js';

export function openWorkspace(filename) {
  try {
    closeSync(openSync(filename, 'wx', 0o600));
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
  }
  const db = new DatabaseSync(filename);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
    if (tables.length && !tables.some(({ name }) => name === 'goaltrace_workspace')) {
      throw new InputError('请选择 GoalTrace 工作区文件。');
    }
    db.exec(`CREATE TABLE IF NOT EXISTS goaltrace_workspace (
      singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
      revision INTEGER NOT NULL,
      payload TEXT NOT NULL
    )`);
    db.prepare('INSERT OR IGNORE INTO goaltrace_workspace VALUES (1, 0, ?)').run(JSON.stringify(emptyWorkspace()));
    const select = db.prepare('SELECT revision, payload FROM goaltrace_workspace WHERE singleton = 1');
    const update = db.prepare('UPDATE goaltrace_workspace SET revision = ?, payload = ? WHERE singleton = 1');
    const read = () => {
      const { revision, payload } = select.get();
      const workspace = JSON.parse(payload);
      if (workspace.schemaVersion !== workspaceSchemaVersion) throw new InputError('工作区版本不受支持。');
      return { revision, workspace };
    };
    const initial = select.get();
    if ([1, 2, 3].includes(JSON.parse(initial.payload).schemaVersion)) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const { revision, payload } = select.get();
        const previous = JSON.parse(payload);
        const upgraded = migrateWorkspace(previous);
        if (upgraded !== previous) update.run(revision + 1, JSON.stringify(upgraded));
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    }
    read();
    return {
      read,
      preview: (data) => previewImport(read().workspace, data),
      write(revision, command) {
        db.exec('BEGIN IMMEDIATE');
        try {
          const current = read();
          const operation = feedbackOperation(command);
          const receipt = operation && current.workspace.feedback.receipts.find((entry) => entry.id === operation.id);
          if (receipt) {
            if (receipt.hash !== operation.hash) throw new InputError('这次操作已提交。请重新打开表单后再做修改。');
            db.exec('COMMIT');
            return { ...current, result: receipt.result };
          }
          if (revision !== current.revision) throw new InputError('工作区已更新，请核对最新内容后重试。', 409);
          const result = mutate(current.workspace, command);
          if (operation) current.workspace.feedback.receipts.push({ ...operation, result });
          const nextRevision = revision + 1;
          update.run(nextRevision, JSON.stringify(current.workspace));
          db.exec('COMMIT');
          return { revision: nextRevision, workspace: current.workspace, result };
        } catch (error) {
          db.exec('ROLLBACK');
          throw error;
        }
      },
      close: () => db.close()
    };
  } catch (error) {
    db.close();
    throw error;
  }
}
