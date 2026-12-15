export interface ReasoningStep {
  id: string;
  title: string;
  content: string;
  preview: string;
}

const activityLabels: [RegExp, string][] = [
  [/\b(summariz\w*|compacting|compact\w*)\b/i, "Summarizing earlier messages"],
  [/\b(test(?:ing|s)?|verif(?:y|ying|ication)|validat\w*|check(?:ing)?\s+(?:the\s+)?results?)\b/i, "Checking the approach"],
  [/\b(debug\w*|fix(?:ing)?|bug|error|exception|traceback)\b/i, "Investigating the issue"],
  [/\b(compar\w*|trade-?offs?|alternatives?|options|weigh\w*)\b/i, "Comparing options"],
  [/\b(calculat\w*|equations?|formula|arithmetic|probability)\b/i, "Working through the calculation"],
  [/\b(implement\w*|refactor\w*|function|component|code|typescript|javascript|python)\b/i, "Planning the implementation"],
  [/\b(design\w*|layout|styling|animation|interface|visual)\b/i, "Refining the design"],
  [/\b(search\w*|research\w*|sources?|evidence|references?)\b/i, "Considering relevant information"],
  [/\b(summar\w*|conclu\w*|final\w*|respond\w*|answer)\b/i, "Preparing the response"],
  [/\b(request|requirements?|user|asking|understand\w*)\b/i, "Understanding the request"],
];

function plainText(text: string) {
  return text.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/<[^>]*>/g, "").replace(/[*_`#~]/g, "").replace(/\s+/g, " ").trim();
}

function shorten(text: string, limit: number) {
  if (text.length <= limit) return text;
  const slice = text.slice(0, limit - 1);
  const boundary = slice.lastIndexOf(" ");
  return `${slice.slice(0, boundary > limit / 2 ? boundary : slice.length).trimEnd()}…`;
}

/* Use Provider Sections When Available; Unstructured Text Gets Conservative Context Labels. */
export function getReasoningSteps(reasoning: string): ReasoningStep[] {
  const sections: { heading: string; paragraphs: string[] }[] = [];
  let current = { heading: "", paragraphs: [] as string[] };
  let fence = "";
  for (const line of reasoning.replace(/\r\n?/g, "\n").split("\n")) {
    const marker = line.trim().match(/^(`{3,}|~{3,})/);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && line.trim() === marker[1]) fence = "";
      current.paragraphs.push(line);
      continue;
    }
    const heading = !fence && (line.match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/)?.[1] || line.match(/^\s*\*\*(.+?)\*\*\s*$/)?.[1]);
    if (heading) {
      if (current.heading || current.paragraphs.join("\n").trim()) sections.push(current);
      current = { heading, paragraphs: [] };
    } else {
      current.paragraphs.push(line);
    }
  }
  if (current.heading || current.paragraphs.join("\n").trim()) sections.push(current);

  const steps: ReasoningStep[] = [];
  for (const section of sections) {
    const text = section.paragraphs.join("\n").trim();
    // Keep code fences intact instead of treating their blank lines as separate activities.
    const chunks = section.heading || /(?:^|\n)\s*(?:`{3,}|~{3,})/.test(text) ? [text || section.heading] : text.split(/\n\s*\n/);
    for (const chunk of chunks) {
      const content = chunk.trim();
      if (!content) continue;
      const plain = plainText(content);
      const title = section.heading ? shorten(plainText(section.heading), 56) : activityLabels.find(([pattern]) => pattern.test(plain.slice(0, 280)))?.[1] || "Reviewing the approach";
      const previous = steps[steps.length - 1];
      if (!section.heading && previous?.title === title) {
        previous.content += `\n\n${content}`;
        previous.preview = shorten(plainText(previous.content), 160);
      } else {
        steps.push({ id: `step-${steps.length}`, title, content, preview: shorten(plain, 160) });
      }
    }
  }
  return steps;
}