## Agent skills

### Issue tracker

Local markdown files under `.scratch/<feature-slug>/`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five canonical triage roles (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context layout (`GLOSSARY.md` and `docs/adr/` at the repo root). See `docs/agents/domain.md`.

## Branch protection

- Never force-push to `main` (`git push --force` / `--force-with-lease`), rewrite history on `main`, or delete the `main` branch.
- Do not commit or push directly to `main` unless the user explicitly requests it; work on a feature branch instead.

## External contracts

- Verify third-party platform contracts (e.g. Vercel Deploy Button query params, Marketplace env var names) against official docs before freezing a spec.
