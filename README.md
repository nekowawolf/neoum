<p align="center">
  <img src="frontend/public/img/Neoum1.png" alt="Neoum logo" width="130" />
</p>

<h1 align="center">Neoum</h1>

<p align="center">
  <strong>A self-hosted AI workspace for conversations, research, and agent workflows.</strong>
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-blue.svg?style=flat-square" alt="License: MIT" /></a>
  <a href="https://www.npmjs.com/package/neoum"><img src="https://img.shields.io/npm/v/neoum?style=flat-square&logo=npm" alt="npm version" /></a>
  <img src="https://img.shields.io/badge/Backend-Python-3776AB?style=flat-square&logo=python&logoColor=white" alt="Backend: Python" />
  <img src="https://img.shields.io/badge/Frontend-Next.js-black?style=flat-square&logo=next.js" alt="Frontend: Next.js" />
</p>

<p align="center">
  <a href="https://neoum.vercel.app">Website</a> ·
  <a href="#installation">Installation</a> ·
  <a href="CONTRIBUTING.md">Contributing</a>
</p>

---

<p align="center">
  <img src="frontend/public/img/neoum-ui.png" alt="Neoum workspace preview" width="800" />
</p>

Neoum brings chat, files, research, and agent tools into one workspace. Connect your own AI provider, choose a model, and keep workspace data on your own machine. Requests are processed by your configured provider; self-hosting does not make external AI services run locally.

## Features

- **Bring your own provider:** Connect your AI provider, discover available models, and adjust reasoning levels where supported.
- **Research in context:** Use web and academic search, attach documents, and keep files and links organized in the Library.
- **Create and review files:** Generate downloadable documents and preview supported attachments without leaving the conversation.
- **Agent workflows:** Extend conversations with imported skills and optional SSH tools, with permission controls for agent actions.
- **Self-hosted storage:** Store conversations and files locally, with encrypted provider credentials and password-protected access in the Docker deployment.

## How it works

<p align="center">
  <img src="https://i.ibb.co.com/7dFZVTFN/neoum-flow.gif" alt="Neoum request and tool workflow" width="800" />
</p>

1. **Connect a provider.** Add a base URL and API key in Settings, then pick a model. Provider keys are Fernet-encrypted and stay on the backend.
2. **Provide context.** The Next.js workspace sends chat and uploads. Files are parsed in a disposable Python subprocess (`zipfile`, `tarfile`, `libarchive-c`, `pypdfium2`, `python-docx`, `python-pptx`, `openpyxl`, `Pillow`), then merged with recent messages, the rolling summary and workspace facts. Enabled skills are plain `SKILL.md` text from SQLite.
3. **Run the agent loop.** FastAPI streams the reply and runs tool calls (max 8 rounds, 12 calls):
   - **Research:** `web_search` / `web_fetch` via Websift (DuckDuckGo), `academic_search` via Crossref.
   - **Remote operations:** OpenSSH client, one session per command, pinned host key, 10-minute approval card for risky commands in Ask mode.
   - **Secure Store:** Fernet secrets decrypted server-side, then sent with HTTPX to an allow-listed HTTPS host.
   - **Files & Library:** `create_file` renders DOCX/PDF with `python-docx`, ReportLab, LibreOffice and fontconfig; output is saved to the chat's Library.
4. **Review the results.** The answer streams back to the browser while the chat, attachments and Library items persist in local SQLite (WAL mode).

## Installation

### Using npm

Requires **Node.js 20 or later**, **Git**, and a running **Docker Engine with Docker Compose v2**. The npm package is a CLI that downloads the matching release and runs the frontend and backend in Docker; it does not include an AI model.

```bash
npm install -g neoum
neoum start
```

Open [http://localhost:3000](http://localhost:3000). The first start builds the containers and may take several minutes.

Sign in with the initial password **`1212`**, then change it in **Settings → Access & Security**. Add your provider in **Settings → AI Providers** to start using AI features. Provider access and usage charges are managed separately.

| Command | Description |
| --- | --- |
| `neoum start` | Start the workspace in the background. |
| `neoum stop` | Stop containers without deleting saved data. |
| `neoum status` | Show container status. |
| `neoum logs` | Follow logs from both services. |
| `neoum logs backend` | Follow backend logs only. |

To update the CLI and running workspace:

```bash
npm install -g neoum@latest
neoum update
```

The CLI keeps its source checkout and encryption key in `~/.neoum` by default. Set `NEOUM_HOME` to use another directory, and keep that value consistent across commands. Back up both the Docker data volume and the `.env` file in this directory; losing the key makes stored credentials unreadable.

### Using Docker Compose

To manage the deployment directly, clone the repository and create a root `.env` file with a persistent encryption key:

```bash
git clone https://github.com/nekowawolf/neoum.git
cd neoum
node -e "console.log('NEOUM_MASTER_KEY=' + require('node:crypto').randomBytes(32).toString('base64url'))" > .env
docker compose up -d --build
```

The key-generation command requires Node.js. Run it only for a new installation; do not overwrite an existing key. Keep `.env` private and include it in your backups.

Open [http://localhost:3000](http://localhost:3000) and follow the same sign-in and provider setup above.

```bash
docker compose logs -f   # Follow service logs
docker compose down      # Stop without deleting the data volume
```

Workspace data persists in the `neoum_data` volume declared in `compose.yaml`. Do not use `docker compose down -v` unless you intend to delete it. Choose either the CLI or manual Compose workflow for an installation to avoid port conflicts and separate data volumes.

The default deployment binds the frontend to `127.0.0.1:3000` and the backend to `127.0.0.1:8000`. For remote access, use HTTPS, keep authentication enabled, and configure the frontend backend URL and backend CORS origins for your deployment. SSH tools also require an OpenSSH client inside the backend runtime; the current Docker image does not include it.

## Tech stack

- **Frontend:** Next.js, TypeScript, Tailwind CSS.
- **Backend:** Python, FastAPI, SQLite.
- **Distribution:** npm CLI and Docker Compose.

## Contributing

Bug reports, feature requests, documentation improvements, and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for the project structure and local development setup.

## Contributors

Thanks to everyone who contributes to Neoum.

<a href="https://github.com/nekowawolf/neoum/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=nekowawolf/neoum" alt="Neoum contributors" />
</a>

## License

Released under the [MIT License](LICENSE).
