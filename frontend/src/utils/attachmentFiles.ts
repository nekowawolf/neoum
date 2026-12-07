// Originals live only in this page's memory, never in chat history or browser storage.
// Viewers accept a Blob so a backend-provided file can use the same UI later.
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