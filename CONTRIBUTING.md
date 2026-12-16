# Contributing to Neoum

Contributions are welcome, including bug reports, documentation, and code. For substantial changes, open an issue first to discuss scope and implementation.

## Architecture overview

Neoum is a monorepo with a Next.js frontend, a Python/FastAPI backend, and an npm CLI for Docker-based installations.

### Project structure

```text
neoum/
├── backend/
│   ├── app/
│   │   ├── routers/       # API endpoints
│   │   ├── services/      # Providers, agent tools, files, search, and SSH
│   │   ├── auth.py        # Workspace sessions and access control
│   │   ├── config.py      # Environment configuration
│   │   ├── database.py    # SQLite schema and connection helpers
│   │   └── security.py    # Credential encryption and password hashing
│   ├── .env.example      # Backend configuration template
│   ├── pyproject.toml    # Python dependencies and tooling
│   └── run.py            # API server entry point
├── frontend/
│   ├── public/           # Static assets
│   └── src/
│       ├── app/          # Next.js pages, layouts, and API routes
│       ├── components/   # Workspace UI and shared components
│       ├── hooks/        # State and data-fetching hooks
│       ├── lib/          # API client and shared application logic
│       ├── styles/       # Global styles and themes
│       ├── types/        # TypeScript types
│       └── utils/        # Attachment and UI helpers
├── cli/
│   └── bin/neoum.js      # Published CLI entry point
├── .github/workflows/    # npm release automation
└── compose.yaml          # Self-hosted deployment
```

## Local development

Requires **Node.js 20.9 or later**, **Python 3.11 or later**, **uv**, and **Git**. Install the system `libarchive` library for archive handling. Document font discovery uses `fontconfig`; SSH features require an OpenSSH client. The backend Dockerfile lists the base runtime packages used by the container deployment.

```bash
git clone https://github.com/nekowawolf/neoum.git
cd neoum
npm run setup
npm run backend-setup
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

Generate an encryption key and replace the placeholder value of `NEOUM_MASTER_KEY` in `backend/.env`:

```bash
cd backend
uv run python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"
cd ..
```

Keep this key stable so previously saved credentials remain readable. Never commit `.env` files, credentials, database files, or private user data.

Run the backend and frontend in separate terminals from the repository root:

```bash
# Terminal 1
npm run backend-dev
```

```bash
# Terminal 2
npm run dev
```

The frontend runs at `http://localhost:3000`, with the API at `http://127.0.0.1:8000`. The frontend example environment points to this local backend. Without a configured backend URL, the frontend runs in demo mode.

The development backend binds to loopback and disables login by default. Keep it local, or enable `NEOUM_AUTH_ENABLED=true` before exposing it through a proxy. See the comments in `backend/.env.example` for deployment guidance.

## Before submitting a pull request

- Keep changes focused and follow the conventions in the affected files.
- Read `frontend/AGENTS.md` before changing frontend code, including its guidance on the installed Next.js documentation.
- Update documentation when behavior or setup changes.
- Verify the relevant user flow and include reproduction steps or test results. Add screenshots for visible UI changes.
- Run the frontend checks from the repository root:

```bash
npm run lint
npm run build
```

For CLI changes, check syntax and command help without starting containers:

```bash
node --check cli/bin/neoum.js
node cli/bin/neoum.js --help
```

For backend changes, verify the affected API endpoints against a local development instance, including error handling and permissions where relevant.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/) with a short, descriptive English subject:

- `feat`: a new feature.
- `fix`: a bug fix.
- `docs`: documentation changes.
- `refactor`: restructuring without changing behavior.
- `test`: test additions or updates.
- `chore`: tooling, dependency, or maintenance changes.

## License

By submitting a contribution, you agree that it may be distributed under the project's [MIT License](LICENSE).
