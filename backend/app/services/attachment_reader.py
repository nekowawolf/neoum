"""Extract bounded document text and vision inputs in a disposable worker process."""

import base64
import codecs
import io
import json
import sys
import warnings
from contextlib import closing
from pathlib import PurePath
from zipfile import ZipFile

from charset_normalizer import from_bytes
from PIL import Image, ImageOps

MAX_FILE_BYTES = 20 * 1024 * 1024
MAX_TEXT_CHARS = 100_000
MAX_IMAGES = 10
MAX_DOCUMENT_PAGES = 100
MAX_IMAGE_PIXELS = 40_000_000
TEXT_EXTENSIONS = set((
    "txt md markdown csv tsv json jsonl log rst tex js jsx ts tsx mjs cjs html htm css scss "
    "sass less py ipynb java c h cpp hpp cc cs go rs rb php swift kt kts dart vue svelte "
    "sh bash zsh sql xml yaml yml toml ini cfg conf env graphql gql r lua ex exs erl zig"
).split())
IMAGE_EXTENSIONS = {"jpg", "jpeg", "png", "gif", "webp", "avif", "bmp", "ico", "tif", "tiff"}


def image_part(image: Image.Image) -> dict:
    """Normalize orientation, dimensions, and format without forwarding image metadata."""
    if image.width * image.height > MAX_IMAGE_PIXELS:
        raise ValueError("Image exceeds the 40 megapixel processing limit.")
    image = ImageOps.exif_transpose(image)
    image.thumbnail((1600, 1600))
    if image.mode in {"RGBA", "LA", "P"}:
        rgba = image.convert("RGBA")
        background = Image.new("RGB", rgba.size, "white")
        background.paste(rgba, mask=rgba.getchannel("A"))
        image = background
    else:
        image = image.convert("RGB")
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=82)
    return {"type": "image_url", "image_url": {
        "url": "data:image/jpeg;base64," + base64.b64encode(buffer.getvalue()).decode("ascii"),
    }}


def read_image(data: bytes) -> dict:
    with warnings.catch_warnings():
        warnings.simplefilter("error", Image.DecompressionBombWarning)
        with Image.open(io.BytesIO(data)) as image:
            return image_part(image)


def text_part(text: str) -> dict:
    if len(text) > MAX_TEXT_CHARS:
        text = text[:MAX_TEXT_CHARS] + "\n[Text truncated at 100,000 characters.]"
    return {"type": "text", "text": text or "[This file contains no readable text.]"}


def check_office_archive(data: bytes) -> None:
    """Reject oversized expanded Office packages before XML parsers read their members."""
    with ZipFile(io.BytesIO(data)) as archive:
        entries = archive.infolist()
        if len(entries) > 5000 or sum(entry.file_size for entry in entries) > 100 * 1024 * 1024:
            raise ValueError("The expanded document exceeds the processing limit.")
        if any(entry.flag_bits & 1 for entry in entries):
            raise ValueError("Encrypted documents are not supported.")


def read_pdf(data: bytes) -> list[dict]:
    import pypdfium2 as pdfium

    parts, characters, images = [], 0, 0
    with closing(pdfium.PdfDocument(data)) as document:
        for index in range(min(len(document), MAX_DOCUMENT_PAGES)):
            if characters >= MAX_TEXT_CHARS:
                parts.append(text_part("[Remaining PDF pages omitted at the text processing limit.]"))
                break
            with closing(document[index]) as page:
                with closing(page.get_textpage()) as textpage:
                    count = textpage.count_chars()
                    remaining = MAX_TEXT_CHARS - characters
                    text = textpage.get_text_range(0, min(count, remaining)).strip() if count else ""
                characters += len(text)
                parts.append(text_part(f"[PDF page {index + 1}]\n{text}"))
                if count > remaining:
                    parts.append(text_part("[Page text truncated at the document processing limit.]"))
                if len(text) < 40:
                    if images >= MAX_IMAGES:
                        parts.append(text_part("[Scanned page image omitted at the 10-image processing limit.]"))
                        continue
                    width, height = page.get_size()
                    if width <= 0 or height <= 0:
                        raise ValueError("The PDF contains an invalid page size.")
                    with closing(page.render(scale=min(2, 1600 / max(width, height)))) as bitmap:
                        with bitmap.to_pil() as image:
                            parts.append(image_part(image))
                    images += 1
        if len(document) > MAX_DOCUMENT_PAGES:
            parts.append(text_part(f"[Only the first {MAX_DOCUMENT_PAGES} of {len(document)} PDF pages were processed.]"))
    return parts or [text_part("")]


def read_office(data: bytes, extension: str) -> list[dict]:
    check_office_archive(data)
    lines, images, characters = [], [], 0

    def append(text: str) -> bool:
        nonlocal characters
        remaining = MAX_TEXT_CHARS - characters
        if remaining <= 0:
            return False
        lines.append(text[:remaining])
        characters += len(text) + 1
        return characters < MAX_TEXT_CHARS

    if extension == "docx":
        from docx import Document
        from docx.table import Table

        document = Document(io.BytesIO(data))
        for block in document.iter_inner_content():
            text = "\n".join("\t".join(cell.text for cell in row.cells) for row in block.rows) if isinstance(block, Table) else block.text
            if not append(text):
                break
    elif extension == "pptx":
        from pptx import Presentation

        presentation = Presentation(io.BytesIO(data))
        for index, slide in enumerate(presentation.slides):
            if index >= MAX_DOCUMENT_PAGES or not append(f"[Slide {index + 1}]"):
                append("[Remaining slides omitted at the processing limit.]")
                break
            for shape in slide.shapes:
                if shape.has_text_frame:
                    append(shape.text_frame.text)
                if shape.has_table:
                    for row in shape.table.rows:
                        if not append("\t".join(cell.text for cell in row.cells)):
                            break
    else:
        from openpyxl import load_workbook

        workbook = load_workbook(io.BytesIO(data), read_only=True, data_only=False, keep_links=False)
        try:
            for sheet in workbook:
                if not append(f"[Sheet: {sheet.title}]"):
                    break
                for row in sheet.iter_rows(max_row=10000, max_col=100, values_only=True):
                    if not append("\t".join(str(value) if value is not None else "" for value in row)):
                        break
                if (sheet.max_row and sheet.max_row > 10000) or (sheet.max_column and sheet.max_column > 100):
                    append("[Sheet limited to 10,000 rows and 100 columns.]")
        finally:
            workbook.close()

    if extension in {"docx", "pptx"}:
        prefix = "word/media/" if extension == "docx" else "ppt/media/"
        with ZipFile(io.BytesIO(data)) as archive:
            media = [entry for entry in archive.infolist() if entry.filename.startswith(prefix)]
            for entry in media[:MAX_IMAGES]:
                try:
                    images.append(read_image(archive.read(entry)))
                except (ValueError, OSError, Image.DecompressionBombError, Image.DecompressionBombWarning):
                    append("[An embedded image could not be decoded.]")
            if len(media) > MAX_IMAGES:
                append("[Additional embedded images omitted at the 10-image processing limit.]")
    if characters >= MAX_TEXT_CHARS:
        lines.append("[Text truncated at 100,000 characters.]")
    return [text_part("\n".join(lines)), *images]


def extract_attachment(data: bytes, name: str, mime_type: str) -> list[dict]:
    """Read supported content without executing macros, formulas, or embedded files."""
    if len(data) > MAX_FILE_BYTES:
        raise ValueError("Each attachment must be 20 MB or smaller.")
    extension = PurePath(name).suffix.lower().lstrip(".")
    if extension == "pdf" or data.startswith(b"%PDF-"):
        return read_pdf(data)
    if extension in {"docx", "pptx", "xlsx"}:
        return read_office(data, extension)
    if extension in IMAGE_EXTENSIONS or mime_type.startswith("image/"):
        return [read_image(data)]
    if extension in TEXT_EXTENSIONS or mime_type.startswith("text/") or mime_type in {"application/json", "application/xml"} or name.lower() in {"dockerfile", "makefile"}:
        sample = data[:1024 * 1024]
        try:
            text = codecs.getincrementaldecoder("utf-8-sig")().decode(sample, final=len(sample) == len(data))
        except UnicodeDecodeError:
            if sample.startswith((b"\xff\xfe", b"\xfe\xff")):
                text = sample.decode("utf-16")
            else:
                match = from_bytes(sample).best()
                if match is None:
                    raise ValueError("The text encoding could not be detected.")
                text = str(match)
        if "\x00" in text:
            raise ValueError("This file contains binary data, not readable text.")
        if len(data) > len(sample):
            text += "\n[Only the first 1 MB of file data was decoded.]"
        return [text_part(text)]
    raise ValueError("Unsupported file type. Use an image, PDF, DOCX, PPTX, XLSX, or text/code file.")


if __name__ == "__main__":
    if sys.platform == "linux":
        import resource

        resource.setrlimit(resource.RLIMIT_AS, (1536 * 1024 * 1024, 1536 * 1024 * 1024))
        resource.setrlimit(resource.RLIMIT_CPU, (40, 40))
    try:
        result = {"parts": extract_attachment(sys.stdin.buffer.read(MAX_FILE_BYTES + 1), sys.argv[1], sys.argv[2])}
    except ValueError as error:
        result = {"error": str(error)}
    except Exception:
        result = {"error": "This file could not be read. It may be damaged, encrypted, or unsupported."}
    sys.stdout.write(json.dumps(result, ensure_ascii=True))