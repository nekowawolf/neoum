"""Create bounded, private assistant attachments without executing model-generated code."""

import io
import json
import re
import sqlite3
from uuid import uuid4
from xml.sax.saxutils import escape

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.database import database, now_iso
from app.services.attachments import MAX_CHAT_ATTACHMENTS, MAX_FILE_BYTES, attachment_metadata
from app.services.document_fonts import pdf_font_name

MAX_GENERATED_CHARACTERS = 500_000
CODE_FILE_THRESHOLD = 10_000
TEXT_EXTENSIONS = {
    "txt", "md", "markdown", "csv", "tsv", "json", "jsonl", "log", "rst", "tex",
    "js", "jsx", "ts", "tsx", "mjs", "cjs", "html", "htm", "css", "scss", "sass",
    "less", "py", "ipynb", "java", "c", "h", "cpp", "hpp", "cc", "cs", "go", "rs",
    "rb", "php", "swift", "kt", "kts", "dart", "vue", "svelte", "sh", "bash", "zsh",
    "sql", "xml", "yaml", "yml", "toml", "ini", "cfg", "conf", "graphql", "gql", "r",
    "lua", "ex", "exs", "erl", "zig",
}
MIME_TYPES = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "json": "application/json", "csv": "text/csv", "html": "text/html",
    "xml": "application/xml", "txt": "text/plain", "md": "text/markdown",
}
LANGUAGE_EXTENSIONS = {
    "javascript": "js", "typescript": "ts", "python": "py", "bash": "sh",
    "shell": "sh", "csharp": "cs", "c#": "cs", "c++": "cpp", "rust": "rs",
    "ruby": "rb", "kotlin": "kt", "plaintext": "txt", "text": "txt",
}


class FileRequest(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    filename: str = Field(min_length=1, max_length=180, description="A plain filename with extension, never a path.")
    content: str = Field(max_length=MAX_GENERATED_CHARACTERS, description="Complete UTF-8 text. For PDF/DOCX use paragraphs and optional # headings; for JSON provide valid JSON; for CSV provide properly quoted CSV. No base64 or executable generation scripts.")
    title: str = Field(default="", max_length=200, description="Optional document heading for PDF or DOCX.")
    font_family: str = Field(default="", max_length=100, description="Optional font family for PDF/DOCX, e.g. Times New Roman, Arial or Liberation Serif. Set only when the user requests a font; omit otherwise to keep the existing default. DOCX stores this name (the viewer needs the font); PDF requires the exact family installed on the backend, or an explicit standard PDF font name such as Times-Roman. No paths or URLs.")

    @field_validator("font_family")
    @classmethod
    def validate_font_family(cls, value: str) -> str:
        if any(not character.isprintable() or character in "/\\" for character in value):
            raise ValueError("Use a font family name without paths or control characters.")
        return value.strip()


FILE_TOOL = {"type": "function", "function": {
    "name": "create_file",
    "description": "Create and attach a real downloadable file to this reply. Supports PDF, DOCX and UTF-8 text/code files including JSON, CSV, TXT, Markdown, HTML, Python and JavaScript. PDF/DOCX are rendered from supplied text, not code. File contents are data and are never executed. Maximum 500,000 characters per file and 20 files per chat. Use when the user requests a file, or for code longer than 10,000 characters. The UI displays the returned attachment automatically.",
    "parameters": FileRequest.model_json_schema(),
}}


def _validate_name(name: str) -> str:
    if name != name.strip() or name in {".", ".."} or any(character in '/\\<>:"|?*' or ord(character) < 32 or ord(character) == 127 for character in name):
        raise ValueError("Use a plain filename without paths or control characters.")
    extension = name.rsplit(".", 1)[-1].lower() if "." in name else ""
    if extension not in TEXT_EXTENSIONS | {"pdf", "docx"}:
        raise ValueError("Unsupported output format. Use PDF, DOCX, JSON, CSV, TXT, Markdown or a text/code extension.")
    return extension


def _document_bytes(request: FileRequest, extension: str) -> bytes:
    """Render only escaped text; never allow embedded HTML, macros or resource fetching."""
    buffer = io.BytesIO()
    if extension == "docx":
        from docx import Document
        from docx.oxml.ns import qn

        document = Document()
        if request.font_family:
            for name in ("Normal", "Title", *(f"Heading {level}" for level in range(1, 7))):
                style = document.styles[name]
                style.font.name = request.font_family
                fonts = style.element.get_or_add_rPr().get_or_add_rFonts()
                for script in ("ascii", "hAnsi", "eastAsia", "cs"):
                    fonts.set(qn(f"w:{script}"), request.font_family)
                    theme = "cstheme" if script == "cs" else f"{script}Theme"
                    fonts.attrib.pop(qn(f"w:{theme}"), None)
        if request.title:
            document.add_heading(request.title, 0)
        for line in request.content.splitlines():
            heading = re.match(r"^(#{1,6})\s+(.+)$", line)
            if heading:
                document.add_heading(heading[2], len(heading[1]))
            else:
                document.add_paragraph(line)
        document.save(buffer)
    else:
        from reportlab.lib.styles import ParagraphStyle
        from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

        normal = ParagraphStyle("Body", fontName=pdf_font_name(request.font_family), fontSize=10, leading=15, spaceAfter=7, splitLongWords=True)
        heading_style = ParagraphStyle("Heading", parent=normal, fontSize=16, leading=21, spaceBefore=10, spaceAfter=10)
        story = []
        if request.title:
            story.append(Paragraph(escape(request.title), heading_style))
        for line in request.content.splitlines():
            heading = re.match(r"^(#{1,6})\s+(.+)$", line)
            story.append(Paragraph(escape(heading[2] if heading else line), heading_style if heading else normal) if line.strip() else Spacer(1, 8))
        SimpleDocTemplate(buffer, title=request.title or request.filename, author="Neoum", pageCompression=1).build(story or [Spacer(1, 8)])
    return buffer.getvalue()


def store_generated_file(request: FileRequest, message_id: str) -> dict:
    extension = _validate_name(request.filename)
    if request.font_family and extension not in {"pdf", "docx"}:
        raise ValueError("Font selection is only supported for PDF and DOCX.")
    if any(ord(character) < 32 and character not in "\n\r\t" for character in request.content + request.title):
        raise ValueError("File text cannot contain binary control characters.")
    if extension in {"pdf", "docx"} and len(request.content.splitlines()) > 5000:
        raise ValueError("PDF and DOCX output is limited to 5,000 paragraphs. Use a text file for longer content.")
    if extension in {"json", "ipynb"}:
        # Validate without rewriting the user's requested formatting or numeric values.
        json.loads(request.content, parse_constant=lambda value: (_ for _ in ()).throw(ValueError("JSON cannot contain NaN or Infinity.")))
    data = _document_bytes(request, extension) if extension in {"pdf", "docx"} else request.content.encode("utf-8")
    if len(data) > MAX_FILE_BYTES:
        raise ValueError("Generated files must be 20 MB or smaller.")
    with database() as connection:
        return _insert_file(connection, request, extension, data, message_id)


def _insert_file(connection: sqlite3.Connection, request: FileRequest, extension: str, data: bytes, message_id: str) -> dict:
    message = connection.execute("SELECT conversation_id FROM messages WHERE id = ? AND role = 'assistant'", (message_id,)).fetchone()
    if not message:
        raise ValueError("The assistant message is no longer available.")
    count = connection.execute("SELECT COUNT(*) FROM attachments a JOIN messages m ON m.id = a.message_id WHERE m.conversation_id = ?", (message["conversation_id"],)).fetchone()[0]
    if count >= MAX_CHAT_ATTACHMENTS:
        raise ValueError("This chat has reached its 20-file limit. Start a new chat to create more files.")
    attachment_id = str(uuid4())
    context = request.content[:100_000]
    if len(request.content) > 100_000:
        context += "\n[Generated file content truncated at 100,000 characters for model context.]"
    connection.execute(
        "INSERT INTO attachments (id, message_id, name, size, mime_type, data, content, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        (attachment_id, message_id, request.filename, len(data), MIME_TYPES.get(extension, "text/plain"), data,
         json.dumps([{"type": "text", "text": context}], ensure_ascii=True), now_iso()),
    )
    return attachment_metadata(connection.execute("SELECT id, name, size, mime_type FROM attachments WHERE id = ?", (attachment_id,)).fetchone())


def extract_large_code(content: str, message_id: str) -> tuple[str, list[dict]]:
    """Replace complete oversized fences only after the provider finishes successfully."""
    lines = content.splitlines(keepends=True)
    output, attachments = [], []
    index = 0
    while index < len(lines):
        opening = re.match(r"^ {0,3}(`{3,}|~{3,})([^\r\n]*)[\r\n]*$", lines[index])
        if not opening:
            output.append(lines[index])
            index += 1
            continue
        end = index + 1
        closing = re.compile(rf"^ {{0,3}}{re.escape(opening[1][0])}{{{len(opening[1])},}}\s*$")
        while end < len(lines) and not closing.match(lines[end]):
            end += 1
        if end == len(lines):
            output.extend(lines[index:])
            break
        code = "".join(lines[index + 1:end])
        if code.endswith("\n"):
            code = code[:-1].removesuffix("\r")
        if len(code) > CODE_FILE_THRESHOLD:
            language = opening[2].strip().split()[0].lower() if opening[2].strip() else "txt"
            extension = LANGUAGE_EXTENSIONS.get(language, language)
            if extension not in TEXT_EXTENSIONS:
                extension = "txt"
            filename = f"code-{len(attachments) + 1}.{extension}"
            try:
                attachment = store_generated_file(FileRequest(filename=filename, content=code), message_id)
            except (ValueError, sqlite3.Error):
                # Keep the original code visible if limits prevent durable conversion.
                output.extend(lines[index:end + 1])
            else:
                attachments.append(attachment)
                output.append("\n")
        else:
            output.extend(lines[index:end + 1])
        index = end + 1
    return "".join(output), attachments