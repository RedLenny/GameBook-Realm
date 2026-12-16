// V rámci jednoho procesu provedeme zápisy se stejným klíčem postupně.
// Úpravy různých příběhů nebo zahájení hry různými hráči na sebe nečekají.
export function createWriteQueue() {
  const pending = new Map();
  return async (key, write) => {
    const previous = pending.get(key);
    let release;
    const current = new Promise((resolve) => {
      release = resolve;
    });
    pending.set(key, current);
    try {
      await previous;
      return await write();
    } finally {
      release();
      if (pending.get(key) === current) pending.delete(key);
    }
  };
}
