// Nevyřízená práce je uložená v databázi. Po startu a po chybě ji zkusíme
// dokončit. Prázdná fronta nevyžaduje pravidelné dotazy do databáze.
export function retryWork(name, processBatch) {
  let timer,
    running = false,
    requested = false,
    stopped = false;
  let delay = 1000;

  async function run() {
    timer = null;
    if (stopped) return;
    running = true;
    try {
      const more = await processBatch();
      delay = 1000;
      if (more) requested = true;
    } catch (error) {
      console.error({ operation: name, code: error.code ?? error.name });
      delay = Math.min(delay * 2, 30000);
      requested = true;
    } finally {
      running = false;
      if (requested) schedule();
    }
  }

  function schedule(ms = delay) {
    if (stopped || timer) return;
    if (running) {
      requested = true;
      return;
    }
    requested = false;
    timer = setTimeout(run, ms);
    timer.unref();
  }

  return {
    schedule,
    stop() {
      stopped = true;
      clearTimeout(timer);
    },
  };
}
