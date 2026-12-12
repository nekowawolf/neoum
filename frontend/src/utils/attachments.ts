import type { ChatAttachment } from "@/types/chat";

export const MAX_ATTACHMENT_SIZE = 20 * 1024 * 1024;
export const MAX_CHAT_ATTACHMENTS = 20;
export const PASTED_TEXT_FILE_THRESHOLD = 2000;

export function getPastedTextFileName(text: string) {
  const title = text.slice(0, 512)
    .replace(/[<>:"/\\|?*\p{Cc}\p{Cf}]/gu, " ")
    .replace(/\s+/gu, " ")
    .trim();
  const characters = Array.from(title);
  let excerpt = characters.slice(0, 32).join("");
  if (characters.length > 32 && excerpt.lastIndexOf(" ") >= 16) excerpt = excerpt.slice(0, excerpt.lastIndexOf(" "));
  return `${excerpt.replace(/[\s.]+$/u, "") || "Pasted text"}....txt`;
}

export function getPastedAttachments(clipboard: DataTransfer): File[] | null {
  if (clipboard.files.length) return Array.from(clipboard.files);
  const text = clipboard.getData("text/plain");
  if (text.length <= PASTED_TEXT_FILE_THRESHOLD) return null;
  return [new File([text], getPastedTextFileName(text), { type: "text/plain;charset=utf-8" })];
}

const CODE_EXTENSIONS = new Set([
  "js", "jsx", "ts", "tsx", "mjs", "cjs", "html", "htm", "css", "scss", "sass", "less",
  "py", "ipynb", "java", "c", "h", "cpp", "hpp", "cc", "cs", "go", "rs", "rb", "php",
  "swift", "kt", "kts", "dart", "vue", "svelte", "sh", "bash", "zsh", "sql", "xml",
  "yaml", "yml", "toml", "ini", "graphql", "gql", "r", "lua", "ex", "exs", "erl", "zig",
]);
const ARCHIVE_EXTENSIONS = new Set(["zip", "rar", "7z", "tar", "gz", "gzip", "bz2", "xz", "tgz", "zst"]);
const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "gif", "webp", "avif", "bmp", "svg", "ico", "heic", "heif"]);

export function getFileExtension(name: string) {
  const dot = name.lastIndexOf(".");
  return dot > 0 && dot < name.length - 1 ? name.slice(dot + 1).toLowerCase() : "";
}

export function isImageAttachment(file: Pick<ChatAttachment, "name" | "mimeType">) {
  return Boolean(file.mimeType?.startsWith("image/")) || IMAGE_EXTENSIONS.has(getFileExtension(file.name));
}

export function getAttachmentKind(name: string) {
  const extension = getFileExtension(name);
  if (["doc", "docx"].includes(extension)) return "docx";
  if (["ppt", "pptx"].includes(extension)) return "pptx";
  if (["md", "markdown", "tsv", "jsonl", "log", "rst", "tex", "cfg", "conf"].includes(extension)) return "txt";
  if (["csv", "txt", "mp3", "mp4", "json", "pdf"].includes(extension)) return extension as "csv" | "txt" | "mp3" | "mp4" | "json" | "pdf";
  if (CODE_EXTENSIONS.has(extension) || ["dockerfile", "makefile"].includes(name.toLowerCase())) return "code";
  if (ARCHIVE_EXTENSIONS.has(extension)) return "archive";
  return "unknown";
}

export function formatFileSize(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${Number((bytes / 1024 ** index).toFixed(index === 0 ? 0 : 2))} ${units[index]}`;
}

// Only locally generated raster previews may be restored from chat history.
export function isStoredImagePreview(value: unknown): value is string {
  return typeof value === "string" && /^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/]+=*$/.test(value);
}

export async function prepareAttachment(file: File, signal: AbortSignal, imageUrl?: string): Promise<Pick<ChatAttachment, "previewUrl" | "previewWidth" | "previewHeight">> {
  signal.throwIfAborted();
  if (!imageUrl) {
    // Verify local readability without loading a potentially 20 MB file into memory.
    await file.slice(0, 512).arrayBuffer();
    signal.throwIfAborted();
    return {};
  }

  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    function cleanup() {
      image.onload = null;
      image.onerror = null;
      signal.removeEventListener("abort", abort);
    }
    function abort() {
      cleanup();
      image.src = "";
      reject(new DOMException("Attachment removed", "AbortError"));
    }
    image.onload = () => { cleanup(); resolve(); };
    image.onerror = () => { cleanup(); reject(new Error("Image could not be decoded")); };
    signal.addEventListener("abort", abort, { once: true });
    image.src = imageUrl;
  });
  signal.throwIfAborted();

  // Persist a small preview, never the full original image, in localStorage.
  const scale = Math.min(1, 480 / Math.max(image.naturalWidth, image.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Image previews are not supported");
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => result ? resolve(result) : reject(new Error("Image preview could not be created")), "image/webp", 0.75);
  });
  signal.throwIfAborted();
  const preview = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("Image preview could not be read"));
    reader.readAsDataURL(blob);
  });
  signal.throwIfAborted();
  return { previewUrl: preview, previewWidth: canvas.width, previewHeight: canvas.height };
}