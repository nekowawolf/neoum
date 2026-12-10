const effortOrder = ["minimal", "low", "medium", "high", "xhigh", "max", "ultra"];

export const effortLabels: Record<string, string> = {
  minimal: "Minimal", low: "Light", medium: "Medium", high: "High",
  xhigh: "Extra High", max: "Max", ultra: "Ultra",
};

export function effortLabel(value: string) {
  return Object.hasOwn(effortLabels, value) ? effortLabels[value] : value;
}

// Match K-Hype's visible effort controls; never expose Off/Auto.
export function availableEfforts(levels: readonly string[] = []) {
  return effortOrder.filter((level) => levels.includes(level));
}

export function selectedEffort(levels: readonly string[] = [], current = "") {
  const available = availableEfforts(levels);
  return available.includes(current) ? current : available[0] || "";
}