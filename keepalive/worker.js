// WorldLens keep-alive: one request to the Render backend every 10 minutes.
// Render's free web service sleeps after ~15 minutes with no traffic. Each
// request restarts that timer, so the API answers in under a second.
const HEALTH_URL = 'https://world-lens.onrender.com/api/health';

export default {
  async scheduled(_controller, _env, ctx) {
    ctx.waitUntil(
      fetch(HEALTH_URL, { headers: { 'user-agent': 'WorldLens keep-alive' } }).catch(() => undefined),
    );
  },
};
