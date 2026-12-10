## What and why

<!-- One or two sentences. Link the task id (for example T1.4). -->

## Checklist

- [ ] `npm run check` passes locally
- [ ] Tests cover the new behaviour, including the failure and abuse cases
- [ ] Every new endpoint validates its input (Zod) and has an explicit auth rule
- [ ] Ownership / branch checks are enforced in the service or repository, not only in the route
- [ ] No secrets, personal data or unescaped Pug output added
- [ ] **Did a decision change?** If yes, add or update an ADR in `docs/adr/` and mark the old one superseded
- [ ] `docs/tasks.md` updated (task status)
- [ ] **Migrations are expand/contract** (ADR-050): the version still serving can run on the new schema; nothing is
      dropped in the same release that stops using it
