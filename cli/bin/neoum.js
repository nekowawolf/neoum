#!/usr/bin/env node

import { randomBytes } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const packageJson = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
const repositoryUrl = process.env.NEOUM_REPOSITORY_URL || "https://github.com/nekowawolf/neoum.git";

export function parseCommand(args) {
  const [requestedCommand = "start", ...remaining] = args;
  if (["-h", "--help"].includes(requestedCommand)) return { command: "help" };
  if (["-v", "--version"].includes(requestedCommand)) return { command: "version" };

  const commands = new Set(["start", "stop", "status", "logs", "update"]);
  if (!commands.has(requestedCommand)) {
    throw new Error(`Unknown command: ${requestedCommand}. Run 'neoum --help' for usage.`);
  }
  if (requestedCommand === "logs") {
    if (remaining.length > 1 || (remaining[0] && !["frontend", "backend"].includes(remaining[0]))) {
      throw new Error("Usage: neoum logs [frontend|backend]");
    }
    return { command: requestedCommand, service: remaining[0] };
  }
  if (remaining.length) throw new Error(`Usage: neoum ${requestedCommand}`);
  return { command: requestedCommand };
}

export function createMasterKey(bytes = randomBytes(32)) {
  return bytes.toString("base64url");
}

export function composeArguments(envPath, composePath, args) {
  return ["compose", "--project-name", "neoum", "--env-file", envPath, "--file", composePath, ...args];
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: "inherit", ...options });
  if (result.error) throw new Error(`Could not start ${command}: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`${command} exited with status ${result.status ?? "unknown"}.`);
}

function checkPrerequisites() {
  const docker = spawnSync("docker", ["compose", "version"], { stdio: "ignore" });
  if (docker.error || docker.status !== 0) {
    throw new Error("Docker Engine with the Docker Compose plugin must be installed and running.");
  }
  const git = spawnSync("git", ["--version"], { stdio: "ignore" });
  if (git.error || git.status !== 0) throw new Error("Git must be installed to download the Neoum release source.");
}

function getPaths() {
  const home = resolve(process.env.NEOUM_HOME || join(homedir(), ".neoum"));
  return {
    home,
    source: join(home, "source"),
    env: join(home, ".env"),
  };
}

function ensureSource(sourcePath, home) {
  if (existsSync(sourcePath)) {
    if (!existsSync(join(sourcePath, ".git"))) {
      throw new Error(`Found ${sourcePath}, but it is not a Neoum Git checkout.`);
    }
    return false;
  }

  mkdirSync(home, { recursive: true, mode: 0o700 });
  const temporary = mkdtempSync(join(home, ".source-download-"));
  const checkout = join(temporary, "source");
  const sourceRef = process.env.NEOUM_SOURCE_REF || `v${packageJson.version}`;
  try {
    run("git", ["clone", "--depth", "1", "--branch", sourceRef, "--single-branch", repositoryUrl, checkout]);
    renameSync(checkout, sourcePath);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("git exited")) {
      throw new Error(`Could not download Neoum ${sourceRef}. This CLI version needs a matching GitHub tag.`);
    }
    throw error;
  } finally {
    rmSync(temporary, { recursive: true, force: true });
  }
  return true;
}

function updateSource(sourcePath) {
  const sourceRef = process.env.NEOUM_SOURCE_REF || `v${packageJson.version}`;
  run("git", ["-C", sourcePath, "fetch", "--depth", "1", "origin", sourceRef]);
  run("git", ["-C", sourcePath, "checkout", "--detach", "FETCH_HEAD"]);
}

function ensureEnvironment(envPath, home) {
  mkdirSync(home, { recursive: true, mode: 0o700 });
  if (existsSync(envPath)) return false;
  writeFileSync(envPath, `NEOUM_MASTER_KEY=${createMasterKey()}\n`, { flag: "wx", mode: 0o600 });
  return true;
}

function compose(sourcePath, envPath, args) {
  const composePath = join(sourcePath, "compose.yaml");
  run("docker", composeArguments(envPath, composePath, args), { cwd: sourcePath });
}

function printHelp() {
  console.log(`Neoum ${packageJson.version}

Usage: neoum [command]

Commands:
  start             Build (first run) and start Neoum
  stop              Stop Neoum without deleting saved data
  status            Show container status
  logs [service]    Follow logs (frontend or backend)
  update            Update to this CLI version and rebuild
  --version         Show the CLI version
  --help            Show this help`);
}

function main() {
  const parsed = parseCommand(process.argv.slice(2));
  if (parsed.command === "help") return printHelp();
  if (parsed.command === "version") return console.log(packageJson.version);

  checkPrerequisites();
  const paths = getPaths();
  if (["stop", "status", "logs"].includes(parsed.command) && !existsSync(paths.source)) {
    throw new Error("Neoum has not been started yet. Run 'neoum start' first.");
  }

  if (parsed.command === "update") {
    ensureSource(paths.source, paths.home);
    ensureEnvironment(paths.env, paths.home);
    updateSource(paths.source);
    compose(paths.source, paths.env, ["up", "--detach", "--build", "--remove-orphans"]);
    return console.log("Neoum has been updated and restarted.");
  }

  if (parsed.command === "start") {
    const firstRun = ensureSource(paths.source, paths.home);
    const createdKey = ensureEnvironment(paths.env, paths.home);
    compose(paths.source, paths.env, firstRun
      ? ["up", "--detach", "--build"]
      : ["up", "--detach"]);
    if (createdKey) console.log(`Created a persistent encryption key at ${paths.env}. Keep this file safe and private.`);
    return console.log("Neoum is running at http://localhost:3000");
  }

  const args = parsed.command === "stop"
    ? ["down"]
    : parsed.command === "status"
      ? ["ps"]
      : ["logs", "--follow", ...(parsed.service ? [parsed.service] : [])];
  compose(paths.source, paths.env, args);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main();
  } catch (error) {
    console.error(`neoum: ${error instanceof Error ? error.message : "Command failed."}`);
    process.exitCode = 1;
  }
}