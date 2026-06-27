# Contributing to the backend

`main` must remain deployable. Use short-lived `feat/*`, `fix/*`, `docs/*`, or
`chore/*` branches and open a pull request.

Before pushing:

```powershell
npm ci
npm run verify
```

Never commit `.env`, build output, secrets, or real personal test data.
