"""Discover GitHub skill folders and download immutable, bounded text snapshots."""

import asyncio
import json
import re
from pathlib import PurePosixPath
from urllib.parse import quote, unquote, urlsplit

import httpx
from fastapi import HTTPException

from app.services.plugins import (
    MAX_SKILL_BYTES,
    folder_reasons,
    is_text_file,
    parse_skill,
    safe_path,
    text_content,
)

MAX_CANDIDATES = 40
MAX_DISCOVERY_BYTES = 8 * 1024 * 1024
MAX_TREE_ENTRIES = 30_000


def github_source(value: str) -> dict:
    parsed = urlsplit(value.strip().rstrip("/"))
    if parsed.scheme != "https" or parsed.netloc != "github.com" or parsed.query or parsed.fragment:
        raise ValueError("Use an HTTPS github.com repository, folder or SKILL.md link without query parameters.")
    parts = [unquote(part) for part in parsed.path.strip("/").split("/")]
    if len(parts) < 2 or not all(re.fullmatch(r"[A-Za-z0-9_.-]+", part) and part not in {".", ".."} for part in parts[:2]):
        raise ValueError("Use a valid GitHub repository link.")
    owner, repo = parts[0], parts[1].removesuffix(".git")
    if not repo:
        raise ValueError("Use a valid GitHub repository link.")
    source = {"owner": owner, "repo": repo, "ref": "HEAD", "scope": "", "file": "",
              "url": f"https://github.com/{owner}/{repo}"}
    if len(parts) > 2:
        if len(parts) < 4 or parts[2] not in {"tree", "blob"} or not re.fullmatch(r"[A-Za-z0-9_.-]+", parts[3]) or parts[3] in {".", ".."}:
            raise ValueError("Use a repository or folder/file link. For branch names containing '/', use a commit link.")
        source["ref"] = parts[3]
        path = "/".join(parts[4:])
        if path:
            safe_path(path)
        if parts[2] == "blob":
            if not path or PurePosixPath(path).name != "SKILL.md":
                raise ValueError("The selected GitHub file must be named SKILL.md.")
            source["file"] = path
            parent = str(PurePosixPath(path).parent)
            source["scope"] = "" if parent == "." else parent
        else:
            source["scope"] = path
    return source


async def download(client: httpx.AsyncClient, url: str, limit: int, missing: str, oversized: str) -> bytes:
    """URLs are constructed internally; no redirects, cookies or authorization are forwarded."""
    async with client.stream("GET", url, timeout=12, follow_redirects=False,
                             headers={"Accept": "application/vnd.github+json", "Cookie": "", "Authorization": ""}) as response:
        if response.status_code == 404:
            raise ValueError(missing)
        if response.status_code in {403, 429}:
            raise HTTPException(status_code=429, detail="GitHub denied this request or its rate limit was reached. Try again later.")
        if response.status_code != 200:
            raise ValueError("GitHub could not provide this source. Check repository access and try again.")
        data = bytearray()
        async for chunk in response.aiter_bytes():
            data.extend(chunk)
            if len(data) > limit:
                raise ValueError(oversized)
        return bytes(data)


async def github_json(client: httpx.AsyncClient, path: str, missing: str, limit: int = MAX_DISCOVERY_BYTES) -> dict:
    data = await download(client, "https://api.github.com" + path, limit, missing,
                          "The repository index is too large to inspect safely. Use a smaller repository or upload SKILL.md.")
    try:
        result = json.loads(data)
    except (ValueError, UnicodeError) as error:
        raise ValueError("GitHub returned an invalid repository index.") from error
    if not isinstance(result, dict):
        raise ValueError("GitHub returned an invalid repository index.")
    return result


async def repository_tree(client: httpx.AsyncClient, source: dict, commit: str = "") -> tuple[str, list[dict]]:
    base = f"/repos/{source['owner']}/{source['repo']}"
    ref = commit or source["ref"]
    revision = await github_json(client, f"{base}/commits/{quote(ref, safe='')}",
                                 "The repository or revision could not be accessed. Check the URL and repository visibility.")
    sha = revision.get("sha", "")
    if not isinstance(sha, str) or not re.fullmatch(r"[a-f0-9]{40}", sha) or (commit and sha != commit):
        raise ValueError("GitHub returned an invalid or changed revision. Find skills again.")
    tree = await github_json(client, f"{base}/git/trees/{sha}?recursive=1", "The repository file index could not be accessed.")
    entries = tree.get("tree")
    if tree.get("truncated") or not isinstance(entries, list) or len(entries) > MAX_TREE_ENTRIES:
        raise ValueError("The repository contains too many files to inspect safely. Use a smaller repository or upload SKILL.md.")
    result = []
    for entry in entries:
        if not isinstance(entry, dict) or not isinstance(entry.get("path"), str):
            raise ValueError("GitHub returned an invalid file entry.")
        path = entry["path"]
        if any(part in {".git", "node_modules", ".venv", "__pycache__", ".next"} or part.startswith(".env") for part in path.split("/")):
            continue
        safe_path(path)
        if entry.get("type") in {"blob", "commit"}:
            if not isinstance(entry.get("size", 0), int) or entry.get("size", 0) < 0:
                raise ValueError("GitHub returned an invalid file size.")
            result.append(entry)
    return sha, result


def candidate_paths(source: dict, entries: list[dict]) -> list[str]:
    prefix = source["scope"] + "/" if source["scope"] else ""
    if source["file"]:
        paths = [entry["path"] for entry in entries if entry["path"] == source["file"]]
    else:
        paths = sorted(entry["path"] for entry in entries if entry["path"].startswith(prefix) and PurePosixPath(entry["path"]).name == "SKILL.md")
    if not paths:
        raise ValueError("No SKILL.md files were found at this repository location. Choose another folder or repository.")
    if len(paths) > MAX_CANDIDATES:
        raise ValueError("More than 40 skills were found. Link to a specific skill folder to narrow the search.")
    return paths


def folder_files(path: str, entries: list[dict]) -> dict[str, dict]:
    root = str(PurePosixPath(path).parent)
    prefix = "" if root == "." else root + "/"
    nested = [entry["path"][:-len("SKILL.md")] for entry in entries
              if entry["path"] != path and entry["path"].startswith(prefix) and PurePosixPath(entry["path"]).name == "SKILL.md"]
    return {entry["path"][len(prefix):]: entry for entry in entries
            if entry["path"].startswith(prefix) and not any(entry["path"].startswith(other) for other in nested)}


async def raw_file(client: httpx.AsyncClient, source: dict, commit: str, file: dict, budget: list[int]) -> str:
    size = file.get("size", 0)
    if size > MAX_SKILL_BYTES or size > budget[0]:
        raise ValueError("A skill folder must be 2 MB or smaller, including supporting files.")
    path = quote(file["path"], safe="/")
    data = await download(client, f"https://raw.githubusercontent.com/{source['owner']}/{source['repo']}/{commit}/{path}",
                          min(MAX_SKILL_BYTES, budget[0]), f"Supporting file could not be downloaded: {file['path']}.",
                          "A skill folder must be 2 MB or smaller, including supporting files.")
    budget[0] -= len(data)
    return text_content(data)


async def inspect_folder(client: httpx.AsyncClient, source: dict, commit: str, path: str,
                         entries: list[dict], budget: list[int], full: bool = False) -> tuple[dict, dict[str, str], list[str]]:
    files = folder_files(path, entries)
    main = files.get("SKILL.md")
    if not main or main.get("mode") != "100644":
        raise ValueError("SKILL.md must be a regular text file, not a symlink or executable.")
    content = await raw_file(client, source, commit, main, budget)
    skill = parse_skill(content)
    contents = {"SKILL.md": content}
    reasons = folder_reasons(skill, files, contents)
    if full and not reasons:
        for relative, file in files.items():
            if relative != "SKILL.md" and is_text_file(relative):
                contents[relative] = await raw_file(client, source, commit, file, budget)
                if sum(len(text.encode("utf-8")) for text in contents.values()) > MAX_SKILL_BYTES:
                    raise ValueError("A skill folder must be 2 MB or smaller, including supporting files.")
        reasons = folder_reasons(skill, files, contents)
    return skill, contents, reasons


async def discover_skills(client: httpx.AsyncClient, url: str) -> dict:
    source = github_source(url)
    commit, entries = await repository_tree(client, source)
    paths = candidate_paths(source, entries)
    budget, skills = [MAX_DISCOVERY_BYTES], []
    for path in paths:
        try:
            skill, _, reasons = await inspect_folder(client, source, commit, path, entries, budget, full=True)
            files = folder_files(path, entries)
            skills.append({"path": path, "slug": skill["slug"], "name": skill["name"],
                           "description": skill["description"], "compatible": not reasons,
                           "reason": " ".join(reasons[:3]),
                           "sizeBytes": sum(file.get("size", 0) for file in files.values()),
                           "fileCount": sum(is_text_file(name) for name in files)})
        except ValueError as error:
            skills.append({"path": path, "slug": "", "name": PurePosixPath(path).parent.name or source["repo"],
                           "description": "", "compatible": False, "reason": str(error), "sizeBytes": 0, "fileCount": 0})
        if budget[0] <= 0:
            raise ValueError("The discovery download budget was reached. Link to a specific skill folder.")
    return {"url": url.strip(), "commit": commit, "skills": skills}


async def fetch_skill_folder(client: httpx.AsyncClient, url: str, commit: str, path: str) -> tuple[dict, dict[str, str], str]:
    source = github_source(url)
    safe_path(path)
    revision, entries = await repository_tree(client, source, commit)
    if path not in candidate_paths(source, entries):
        raise ValueError("The selected skill is outside this source. Find skills again.")
    skill, contents, reasons = await inspect_folder(client, source, revision, path, entries, [MAX_SKILL_BYTES], full=True)
    if reasons:
        raise ValueError(" ".join(reasons[:3]))
    source_url = f"{source['url']}/blob/{revision}/{quote(path, safe='/')}"
    return skill, contents, source_url


async def bounded_import(operation):
    try:
        return await asyncio.wait_for(operation, timeout=60)
    except TimeoutError as error:
        raise ValueError("GitHub inspection timed out. Link to a specific skill folder and try again.") from error
    except httpx.HTTPError as error:
        raise ValueError("Could not connect to GitHub. Try again later or upload SKILL.md.") from error