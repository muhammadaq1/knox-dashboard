# Knox — Mobile Technician Dashboard (standalone live)

One Node.js service: frontend + backend together.

## Run
```
npm install
npm start
```
Open http://localhost:3000 (or the Render URL).

## What it does
- Model autocomplete over the full catalog (catalog.json)
- Samsung → Security Patch + Binary Bit. Other brands → Security Patch only (enforced in UI and on the server)
- Tap a problem (FRP / MDM / KG / Bootloader / Firmware / Network Unlock / Dead/Brick) → solution auto-runs, no Find button
- Backend live checks, per combo, cached 6h:
  - The technician's 4 tools only: UnlockTool, Pandora (Z3X), Chimera Pro, F64 Ultra — verdict + linked evidence per tool
  - GSM forums (GSM-Hosting, Martview)
  - Facebook community — public results only; private groups are never accessed
  - YouTube latest — transcript fetched server-side; steps summarised ONLY from a real transcript. No transcript → title + link only ("No transcript — watch manually"), never invented steps
- Bench jobs saved on the server (jobs.json)
- "Latest from the bench" feed refreshes on start and every 24h

## Deploy (Render free)
render.yaml is included: New → Blueprint → pick this repo → free web service.
Free tier sleeps after ~15 min idle; first load after sleep takes ~1 min to wake.
Note: on Render free, the filesystem is ephemeral — cache.json / jobs.json reset on redeploy/restart.
