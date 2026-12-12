// Draft originals stay in page memory, never in browser storage. Sent originals are
// persisted by the backend and may be cached here when restored for preview.
const files = new Map<string, File>();

export function retainAttachmentFile(id: string, file: File) {
  files.set(id, file);
}

export function getAttachmentFile(id: string) {
  return files.get(id);
}

export function releaseAttachmentFile(id: string) {
  files.delete(id);
}

export function clearAttachmentFiles() {
  files.clear();
}