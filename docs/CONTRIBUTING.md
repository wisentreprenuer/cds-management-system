# Contributing Guide

1. **Branching & Commits:** Create feature branches off `master` and use conventional commit prefixes (`feat:`, `fix:`, `docs:`, `test:`, `chore:`).
2. **Formatting:** Run `npm run format` from the root before committing.
3. **Database Changes:** Never modify production tables directly without adding a sequential SQL migration in `supabase/migrations/`. Never drop tables/columns without explicit review.
4. **Security:** Never commit `.env` files or expose `SUPABASE_SERVICE_ROLE_KEY` or LLM API keys to `apps/client`. Always enforce `authenticateUser` and `authorizeGroupRole` on group routes.
5. **Testing:** Run `npm test` in `apps/server` and `npm run build` in `apps/client` before opening a pull request.
