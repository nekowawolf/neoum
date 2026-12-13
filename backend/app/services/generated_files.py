"""Create bounded, private assistant attachments without executing model-generated code."""

import io
import json
import re
import sqlite3
import shutil
import subprocess
import tempfile
from pathlib import Path
from uuid import uuid4
from xml.sax.saxutils import escape

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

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
    content: str = Field(default="", max_length=MAX_GENERATED_CHARACTERS, description="Complete UTF-8 text for text files or a simple PDF/DOCX fallback. For structured PDF/DOCX, use blocks instead. No base64 or executable generation scripts.")
    blocks: list[dict] = Field(default_factory=list, max_length=5000, description="Optional structured PDF/DOCX content. Each block has a type: paragraph (text, optional alignment left/center/right/justify, bold, italic), heading (text, level 1-6, optional alignment), list (items, optional ordered), table (rows as arrays of strings), page_break, or quote (text). Do not include HTML or code.")
    title: str = Field(default="", max_length=200, description="Optional document heading for PDF or DOCX.")
    font_family: str = Field(default="", max_length=100, description="Optional font family for PDF/DOCX, e.g. Times New Roman, Arial or Liberation Serif. Set only when the user requests a font; omit otherwise to keep the existing default. DOCX stores this name (the viewer needs the font); PDF requires the exact family installed on the backend, or an explicit standard PDF font name such as Times-Roman. No paths or URLs.")
    page_numbers: bool = Field(default=False, description="Add page numbers to PDF or DOCX when true.")
    margins_cm: float = Field(default=2.54, ge=1.0, le=5.0, description="Uniform page margins in centimeters for PDF or DOCX.")

    @field_validator("blocks")
    @classmethod
    def validate_blocks(cls, value: list[dict]) -> list[dict]:
        allowed_types = {"paragraph", "heading", "list", "table", "page_break", "quote"}
        allowed_alignment = {"left", "center", "right", "justify"}
        if len(json.dumps(value, ensure_ascii=False)) > MAX_GENERATED_CHARACTERS:
            raise ValueError("Structured document content exceeds the 500,000-character limit.")
        for block in value:
            if not isinstance(block, dict) or block.get("type") not in allowed_types:
                raise ValueError("Each document block must use a supported type.")
            if block.get("alignment", "left") not in allowed_alignment:
                raise ValueError("Document alignment must be left, center, right, or justify.")
            if block["type"] in {"paragraph", "heading", "quote"} and not isinstance(block.get("text"), str):
                raise ValueError("Text blocks require a string value.")
            if block["type"] == "heading" and block.get("level", 1) not in range(1, 7):
                raise ValueError("Heading levels must be between 1 and 6.")
            if block["type"] == "list" and (not isinstance(block.get("items"), list) or not all(isinstance(item, str) for item in block["items"])):
                raise ValueError("List blocks require an array of text items.")
            if block["type"] == "table" and (not isinstance(block.get("rows"), list) or not all(isinstance(row, list) and all(isinstance(cell, str) for cell in row) for row in block["rows"])):
                raise ValueError("Table blocks require rows containing text cells.")
        return value

    @model_validator(mode="after")
    def validate_document_content(self):
        if not self.content and not self.blocks:
            raise ValueError("Provide document content or structured blocks.")
        return self

    @field_validator("font_family")
    @classmethod
    def validate_font_family(cls, value: str) -> str:
        if any(not character.isprintable() or character in "/\\" for character in value):
            raise ValueError("Use a font family name without paths or control characters.")
        return value.strip()


FILE_TOOL = {"type": "function", "function": {
    "name": "create_file",
    "description": "Create and attach a real downloadable file. For PDF/DOCX, provide structured blocks for paragraphs, headings, centered titles, lists, tables, quotes and page breaks; include margins_cm and page_numbers when useful. Supply complete text, never code or HTML. PDF is generated from the same formatted DOCX when LibreOffice is installed, with a matching PDF-renderer fallback. Supports other UTF-8 text/code formats too. Maximum 500,000 characters and 20 files per chat. Use when a downloadable file is requested. The UI displays the attachment automatically.",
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
    """Render safe structured text to DOCX or PDF without executing model content."""
    blocks = request.blocks or _markdown_blocks(request.content)
    document_buffer = _docx_bytes(request, blocks)
    if extension == "docx":
        return document_buffer
    if request.font_family:
        pdf_font_name(request.font_family)
    converted = _convert_docx_to_pdf(document_buffer)
    if converted:
        return converted
    return _reportlab_pdf_bytes(request, blocks)


def _markdown_blocks(content: str) -> list[dict]:
    blocks = []
    for line in content.splitlines():
        heading = re.match(r"^(#{1,6})\s+(.+)$", line)
        blocks.append({"type": "heading", "text": heading[2], "level": len(heading[1])} if heading else {"type": "paragraph", "text": line})
    return blocks


def _docx_bytes(request: FileRequest, blocks: list[dict]) -> bytes:
    from docx import Document
    from docx.enum.text import WD_ALIGN_PARAGRAPH
    from docx.oxml import OxmlElement
    from docx.oxml.ns import qn
    from docx.shared import Cm, RGBColor

    document = Document()
    section = document.sections[0]
    section.top_margin = section.bottom_margin = section.left_margin = section.right_margin = Cm(request.margins_cm)
    alignment_values = {"left": WD_ALIGN_PARAGRAPH.LEFT, "center": WD_ALIGN_PARAGRAPH.CENTER, "right": WD_ALIGN_PARAGRAPH.RIGHT, "justify": WD_ALIGN_PARAGRAPH.JUSTIFY}
    for name in ("Normal", "Title", "Subtitle", "Quote", "List Paragraph", *(f"Heading {level}" for level in range(1, 7))):
        try:
            style = document.styles[name]
        except KeyError:
            continue
        style.font.color.rgb = RGBColor(0, 0, 0)
        style_properties = style.element.get_or_add_rPr()
        color = style_properties.find(qn("w:color"))
        if color is not None:
            color.attrib.pop(qn("w:themeColor"), None)
        if request.font_family:
            style.font.name = request.font_family
            fonts = style_properties.get_or_add_rFonts()
            for script in ("ascii", "hAnsi", "eastAsia", "cs"):
                fonts.set(qn(f"w:{script}"), request.font_family)
                fonts.attrib.pop(qn("w:cstheme" if script == "cs" else f"w:{script}Theme"), None)
    if request.title:
        document.add_heading(request.title, 0).alignment = WD_ALIGN_PARAGRAPH.CENTER
    for block in blocks:
        kind = block["type"]
        alignment = alignment_values[block.get("alignment", "left")]
        if kind == "page_break":
            document.add_page_break()
        elif kind in {"paragraph", "quote"}:
            paragraph = document.add_paragraph(style="Quote" if kind == "quote" else "Normal")
            paragraph.alignment = alignment
            run = paragraph.add_run(block["text"])
            run.bold = bool(block.get("bold", False))
            run.italic = kind == "quote" or bool(block.get("italic", False))
        elif kind == "heading":
            paragraph = document.add_heading(block["text"], block.get("level", 1))
            paragraph.alignment = alignment
        elif kind == "list":
            style = "List Number" if block.get("ordered", False) else "List Bullet"
            for item in block["items"]:
                paragraph = document.add_paragraph(item, style=style)
                paragraph.alignment = alignment
        elif kind == "table":
            rows = block["rows"]
            if rows:
                columns = max(map(len, rows), default=0)
                if columns:
                    table = document.add_table(rows=len(rows), cols=columns)
                    table.style = "Table Grid"
                    for row_index, row in enumerate(rows):
                        for column_index, cell_text in enumerate(row):
                            table.cell(row_index, column_index).text = cell_text
    if request.page_numbers:
        footer = section.footer.paragraphs[0]
        footer.alignment = WD_ALIGN_PARAGRAPH.CENTER
        field = OxmlElement("w:fldSimple")
        field.set(qn("w:instr"), "PAGE")
        footer._p.append(field)
    buffer = io.BytesIO()
    document.save(buffer)
    return buffer.getvalue()


def _convert_docx_to_pdf(document_bytes: bytes) -> bytes | None:
    executable = shutil.which("soffice") or shutil.which("libreoffice")
    if not executable:
        return None
    with tempfile.TemporaryDirectory(prefix="neoum-document-") as temporary_directory:
        directory = Path(temporary_directory)
        source = directory / "document.docx"
        source.write_bytes(document_bytes)
        try:
            subprocess.run(
                [executable, "--headless", f"-env:UserInstallation={(directory / 'profile').as_uri()}", "--convert-to", "pdf", "--outdir", str(directory), str(source)],
                capture_output=True, check=True, timeout=60,
            )
        except (OSError, subprocess.SubprocessError):
            return None
        output = directory / "document.pdf"
        return output.read_bytes() if output.is_file() else None


def _reportlab_pdf_bytes(request: FileRequest, blocks: list[dict]) -> bytes:
    from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_LEFT, TA_RIGHT
    from reportlab.lib.pagesizes import letter
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import cm
    from reportlab.platypus import PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    buffer = io.BytesIO()
    font_name = pdf_font_name(request.font_family)
    alignment_values = {"left": TA_LEFT, "center": TA_CENTER, "right": TA_RIGHT, "justify": TA_JUSTIFY}
    styles = getSampleStyleSheet()
    normal = ParagraphStyle("NeoumBody", parent=styles["BodyText"], fontName=font_name, fontSize=10, leading=15, spaceAfter=7)
    title_style = ParagraphStyle("NeoumTitle", parent=normal, fontSize=18, leading=24, alignment=TA_CENTER, spaceAfter=18)
    story = []
    if request.title:
        story.append(Paragraph(escape(request.title), title_style))
    for block in blocks:
        kind = block["type"]
        if kind == "page_break":
            story.append(PageBreak())
        elif kind == "table":
            rows = block["rows"]
            if rows:
                table = Table([[Paragraph(escape(cell), normal) for cell in row] for row in rows], repeatRows=1)
                table.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.5, "#777777"), ("VALIGN", (0, 0), (-1, -1), "TOP"), ("BACKGROUND", (0, 0), (-1, 0), "#eeeeee")]))
                story.append(table)
                story.append(Spacer(1, 8))
        elif kind == "list":
            for index, item in enumerate(block["items"], 1):
                marker = f"{index}." if block.get("ordered", False) else "•"
                story.append(Paragraph(f"{marker} &nbsp; {escape(item)}", ParagraphStyle("NeoumList", parent=normal, leftIndent=18, alignment=alignment_values[block.get("alignment", "left")])))
        else:
            text = block["text"]
            if kind == "heading":
                level = block.get("level", 1)
                style = ParagraphStyle(f"NeoumHeading{level}", parent=normal, fontSize=max(11, 18 - level), leading=max(15, 23 - level), fontName=font_name, spaceBefore=10, spaceAfter=7)
            elif kind == "quote":
                style = ParagraphStyle("NeoumQuote", parent=normal, leftIndent=18, rightIndent=18, italic=True)
            else:
                style = ParagraphStyle("NeoumParagraph", parent=normal)
            style.alignment = alignment_values[block.get("alignment", "left")]
            if block.get("bold"):
                style.fontName = "Helvetica-Bold" if font_name == "Helvetica" else font_name
            story.append(Paragraph(escape(text).replace("\n", "<br/>"), style))

    def draw_page(canvas, doc):
        if request.page_numbers:
            canvas.saveState()
            canvas.setFont("Helvetica", 9)
            canvas.drawCentredString(letter[0] / 2, 1.2 * cm, str(doc.page))
            canvas.restoreState()

    SimpleDocTemplate(buffer, pagesize=letter, title=request.title or request.filename, author="Neoum", pageCompression=1, leftMargin=request.margins_cm * cm, rightMargin=request.margins_cm * cm, topMargin=request.margins_cm * cm, bottomMargin=request.margins_cm * cm).build(story or [Spacer(1, 8)], onFirstPage=draw_page, onLaterPages=draw_page)
    return buffer.getvalue()


def store_generated_file(request: FileRequest, message_id: str) -> dict:
    extension = _validate_name(request.filename)
    if request.font_family and extension not in {"pdf", "docx"}:
        raise ValueError("Font selection is only supported for PDF and DOCX.")
    content_to_check = request.content + request.title + json.dumps(request.blocks, ensure_ascii=False)
    if any(ord(character) < 32 and character not in "\n\r\t" for character in content_to_check):
        raise ValueError("File text cannot contain binary control characters.")
    if extension in {"pdf", "docx"} and len(request.blocks or request.content.splitlines()) > 5000:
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
    file_context = request.content or json.dumps(request.blocks, ensure_ascii=False)
    context = file_context[:100_000]
    if len(file_context) > 100_000:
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