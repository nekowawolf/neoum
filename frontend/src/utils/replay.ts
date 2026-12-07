export const REPLY_THINKING_MS = 650;

export function splitReplySentences(content: string) {
  return content.match(/[\s\S]*?[.!?](?=\s+[A-Z])\s+|[\s\S]+$/g) ?? [];
}

export function getReplyRevealDuration(content: string) {
  return Math.max(600, content.length * 12);
}