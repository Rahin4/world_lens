# Keep the Render backend awake (free)

Render's free web service sleeps after ~15 minutes idle. The first request then takes 30-60s while it wakes: the frontend shows its normal loading state meanwhile.

## Free keep-alive (optional)

Ping the health endpoint every 10 minutes from a free external cron so the service stays warm during the day:

- UptimeRobot (uptimerobot.com, free tier): add an HTTP(s) monitor for `https://world-lens.onrender.com/api/health` every 5-10 minutes.
- Or cron-job.org / GitHub Actions schedule hitting the same URL.

This keeps the backend warm while you're actively using/sharing the site. It cannot prevent overnight sleep on the free plan, and it should be evenly spaced (not a tight loop).

## Paid option

Render's cheapest always-on instance (~$7/mo) never sleeps. Only worth it if traffic grows.

## Backend wake behaviour in the frontend

React Query retries once and the service worker serves cached catalogue/map data instantly on repeat visits, so a cold start only affects a first-ever visit after a long idle gap.
