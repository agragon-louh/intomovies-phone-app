# IntoMovies App: project rules

## Handoff (the owner's rule, 15 Dec 2026)
- **Read `HANDOFF.md` first** at the start of every session.
- **Update `HANDOFF.md` every time the state changes**, before ending the turn: a commit or
  merge, a session started or finished, a test result from the TV, a decision, a new plan. The
  owner switches sessions and PCs at any moment, so it must always be current.
- Keep it to the newest state only (what is in progress, what is next, what is tested, what is
  not committed, what a newcomer must know). Replace old lines; history lives in Git.
- Plain words. Put the date at the top. No secrets, and no details of unfixed security issues:
  name the ID and point to the known-issues file.
- A builder or reviewer session started from here updates `HANDOFF.md` on its own branch too,
  or reports what should go in it.

## Project facts
- The Android project is in `IntoMoviesAndroid/`. Build: `gradlew test assembleRelease` there.
- The website belongs to the owner's brother and is never changed from this repo.
- `origin` is a public GitHub repo. Never push, merge or tag unless asked.
