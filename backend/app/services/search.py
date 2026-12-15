"""Server-side web and scholarly search tools for connected chat models."""

import json
from urllib.parse import urlsplit

import httpx
from pydantic import BaseModel, ConfigDict, Field, ValidationError, field_validator
from websift import WebSearchClient

SEARCH_TIMEOUT = httpx.Timeout(20.0, connect=8.0)
MAX_RESULTS = 8
MAX_PAGE_CHARS = 12_000


class WebSearchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    query: str = Field(min_length=2, max_length=500, description="Search terms. Include country and recency, such as Indonesia and today.")
    max_results: int = Field(default=6, ge=1, le=MAX_RESULTS)


class WebFetchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    url: str = Field(min_length=8, max_length=2048, description="An HTTP or HTTPS URL returned by web_search.")

    @field_validator("url")
    @classmethod
    def validate_url(cls, value: str) -> str:
        value = value.strip()
        parsed = urlsplit(value)
        if parsed.scheme not in {"http", "https"} or not parsed.hostname or parsed.username or parsed.password:
            raise ValueError("Use a public HTTP or HTTPS URL without embedded credentials.")
        return value


class AcademicSearchRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    query: str = Field(min_length=2, max_length=500, description="Paper title, author, topic, or keywords.")
    max_results: int = Field(default=6, ge=1, le=MAX_RESULTS)


SEARCH_TOOLS = [
    {
        "type": "function",
        "function": {
            "name": "web_search",
            "description": "Search the public web using DuckDuckGo. For current news, include the requested country and time period (for example, 'latest headlines Indonesia today'). Results may not include publication dates; verify dates by reading source pages and be transparent when dates are unavailable. Cite only returned URLs.",
            "parameters": WebSearchRequest.model_json_schema(),
        },
    },
    {
        "type": "function",
        "function": {
            "name": "web_fetch",
            "description": "Read a public webpage or PDF from a URL returned by web_search. Use this to verify publication dates and source details before summarizing. Returns bounded text; it does not bypass paywalls or log in.",
            "parameters": WebFetchRequest.model_json_schema(),
        },
    },
    {
        "type": "function",
        "function": {
            "name": "academic_search",
            "description": "Search Crossref for real scholarly journal articles. Return bibliographic metadata and source URLs; never invent citations.",
            "parameters": AcademicSearchRequest.model_json_schema(),
        },
    },
] 


async def execute_search_tool(name: str, arguments: str, client: httpx.AsyncClient) -> dict:
    """Run an allow-listed search tool and return bounded, source-linked results."""
    try:
        values = json.loads(arguments)
        if not isinstance(values, dict):
            raise TypeError("Expected an object")
        if name == "web_search":
            request = WebSearchRequest.model_validate(values)
            return await _search_web(request)
        if name == "web_fetch":
            request = WebFetchRequest.model_validate(values)
            return await _fetch_web(request)
        if name == "academic_search":
            request = AcademicSearchRequest.model_validate(values)
            return await _search_academic(client, request)
        return {"error": "Unknown search tool."}
    except (json.JSONDecodeError, TypeError, ValueError, ValidationError):
        return {"error": "Invalid search arguments. Follow the tool schema and keep the query concise."}
    except httpx.TimeoutException:
        return {"error": "The search provider timed out. Try again with a narrower query."}
    except httpx.HTTPError:
        return {"error": "The search provider could not be reached. Try again later."}
    except Exception:  # noqa: BLE001 -- Keep upstream and parser internals private to the model.
        return {"error": "Web search could not be completed. Try again with a narrower query."}


async def _search_web(request: WebSearchRequest) -> dict:
    client = WebSearchClient(
        max_results=request.max_results,
        search_timeout=SEARCH_TIMEOUT.read,
        fetch_timeout=SEARCH_TIMEOUT.read,
        max_page_chars=MAX_PAGE_CHARS,
    )
    try:
        response = await client.asearch_structured(request.query.strip())
    finally:
        client.close()
    if not response.ok:
        return {"error": str(response.error_message or "DuckDuckGo search failed.")[:500]}
    return {
        "query": request.query,
        "results": [
            {
                "title": str(item.title or "")[:300],
                "url": str(item.url or "")[:2048],
                "snippet": str(item.snippet or "")[:1200],
            }
            for item in response.results[: request.max_results]
            if item.url
        ],
    }


async def _fetch_web(request: WebFetchRequest) -> dict:
    client = WebSearchClient(
        search_timeout=SEARCH_TIMEOUT.read,
        fetch_timeout=SEARCH_TIMEOUT.read,
        max_page_chars=MAX_PAGE_CHARS,
        output_format="markdown",
    )
    try:
        response = await client.afetch_structured(request.url)
    finally:
        client.close()
    if not response.ok:
        return {"error": str(response.error_message or "The page could not be read.")[:500]}
    return {
        "url": response.final_url or request.url,
        "content": response.content[:MAX_PAGE_CHARS],
        "truncated": response.truncated,
    }


async def _search_academic(client: httpx.AsyncClient, request: AcademicSearchRequest) -> dict:
    response = await client.get(
        "https://api.crossref.org/works",
        params={
            "query.bibliographic": request.query.strip(),
            "filter": "type:journal-article",
            "rows": request.max_results,
            "select": "DOI,title,author,published,published-online,published-print,container-title,URL,type",
        },
        timeout=SEARCH_TIMEOUT,
    )
    response.raise_for_status()
    items = response.json().get("message", {}).get("items", [])
    results = []
    for item in items[: request.max_results]:
        if not isinstance(item, dict):
            continue
        title_values = item.get("title") or []
        journal_values = item.get("container-title") or []
        published = item.get("published-online") or item.get("published-print") or item.get("published") or {}
        date_parts = published.get("date-parts") or []
        date = "-".join(str(part).zfill(2) if index else str(part) for index, part in enumerate(date_parts[0])) if date_parts else ""
        authors = [
            " ".join(part for part in (author.get("given"), author.get("family")) if part)
            for author in item.get("author", [])[:8]
            if isinstance(author, dict)
        ]
        results.append({
            "title": str(title_values[0] if title_values else "")[:500],
            "journal": str(journal_values[0] if journal_values else "")[:300],
            "publishedDate": date,
            "authors": authors,
            "doi": str(item.get("DOI") or "")[:200],
            "url": str(item.get("URL") or "")[:2048],
        })
    return {"provider": "Crossref", "query": request.query, "results": results}