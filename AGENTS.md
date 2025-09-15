# Repository Guidelines

## Project Structure & Module Organization
- Use a clear, flat layout optimized for readability:
  - `src/` — application code (packages/modules under a single top-level namespace).
  - `tests/` — test suites mirroring `src/` structure.
  - `assets/` — sample inputs, fixtures, small media.
  - `scripts/` — one-off utilities (keep idempotent).
  - `docs/` — architecture notes and diagrams.
- Keep module boundaries small and cohesive. Prefer explicit public APIs via `__all__` (Python) or index files (JS/TS).

## Build, Test, and Development Commands
- Prefer Make targets or package scripts; add equivalents per stack.
  - `make setup` — install tools/deps, initialize env.
  - `make test` — run full test suite with coverage.
  - `make lint` — run linters/formatters.
  - `make run` — run the app locally.
- If using Node:
  - `npm ci` / `npm test` / `npm run dev`.
- If using Python:
  - `uv pip install -r requirements.txt` or `poetry install`.
  - `pytest -q` to run tests; `pytest -q tests/path::TestClass::test_case` for a single test.

## Coding Style & Naming Conventions
- Style: keep diffs small, functions short, modules focused.
- Naming: `lower_snake_case` for files/functions, `UpperCamelCase` for classes, `UPPER_SNAKE_CASE` for constants.
- Formatting/linting (adopt per language):
  - Python: `ruff`, `black`, `mypy` (strict on new/changed code).
  - JS/TS: `eslint`, `prettier`, `tsc --noEmit`.
- Treat warnings as errors in CI for touched code.

## Testing Guidelines
- Co-locate tests under `tests/` mirroring `src/` paths: `tests/pkg/test_module.py` or `tests/pkg/module.test.ts`.
- Aim for meaningful coverage on new code; include edge cases and failure paths.
- Structure: Arrange–Act–Assert; avoid shared mutable state; prefer fixtures.

## Commit & Pull Request Guidelines
- Use concise, descriptive commits; Conventional Commits encouraged (e.g., `feat: add line-item parser`).
- Branch names: `feature/…`, `fix/…`, `chore/…`.
- PRs include: purpose, approach, screenshots/logs for UX/CLI changes, and testing notes.
- Keep PRs small and focused; add migration notes if behavior changes.

## Security & Configuration Tips
- Keep secrets out of VCS. Use `.env.example` and document required vars.
- Validate and sanitize any external inputs; prefer allowlists over denylists.

## Agent-Specific Instructions
- Follow this AGENTS.md across the repo scope. If submodules add their own AGENTS.md, the most specific file takes precedence.
