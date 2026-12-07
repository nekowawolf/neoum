export const REPLY_THINKING_MS = 650;

export function getReplyRevealDuration(content: string) {
  return Math.max(600, content.length * 12);
}