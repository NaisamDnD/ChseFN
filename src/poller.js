function fingerprint(db) {
  return JSON.stringify({
    teams: db.listTeams(),
    results: db.listResults(),
  });
}

export function startPoller({ db, fetchTeams, fetchResults, pollMs, onChange }) {
  let lastState = fingerprint(db);
  let inFlight = false;

  async function pollOnce() {
    if (inFlight) return;
    inFlight = true;
    try {
      // Fetch both before writing so a partial failure leaves previous DB state intact.
      const [teams, results] = await Promise.all([
        fetchTeams(),
        fetchResults(),
      ]);
      db.replaceTeams(teams);
      db.upsertResults(results, 'yunite');

      const nextState = fingerprint(db);
      if (nextState !== lastState) {
        lastState = nextState;
        onChange();
      }
    } catch (err) {
      console.error('[poller] Yunite poll failed; keeping previous data:', err);
    } finally {
      inFlight = false;
    }
  }

  pollOnce();
  const timer = setInterval(pollOnce, pollMs);
  timer.unref();

  return {
    pollOnce,
    stop() {
      clearInterval(timer);
    },
  };
}
