# Blues Road

Persoonlijk gitaarplan als installeerbare web-app (PWA): oortraining, intervallen, fretboard en lessen richting John Mayer-blues.

- `index.html`: de app
- `sw.js`: offline werken, updates en meldingen
- `.github/workflows/meldingen.yml` + `scripts/send-push.mjs`: dagelijkse meldingen rond 12:47, 18:47 en 21:47 (Nederlandse tijd)

Secrets voor de meldingen: `VAPID_PUBLIC`, `VAPID_PRIVATE`, `PUSH_SUBSCRIPTIONS`.
