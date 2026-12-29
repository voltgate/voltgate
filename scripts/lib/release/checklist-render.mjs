// Darstellung der Checkliste von `npm run release`: reine Funktionen, ohne Terminal testbar
export const SYMBOL = { open: "○", running: "▸", done: "✓", skipped: "–", failed: "✗" };
const LABEL_WIDTH = 23;
const LINE_WIDTH = 78;
const BAR_WIDTH = 15;
/** Geschätzt wird ein Schritt nie ganz fertig */
const MAX_ESTIMATE = 0.95;

/** `134000` → `2:14` */
export function clock(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export const duration = (ms) => (ms < 100_000 ? `${Math.round(ms / 1000)} s` : `${clock(ms)} min`);
const cut = (text, width) => (text.length > width ? `${text.slice(0, width - 1)}…` : text);

/** `left` links, `right` rechtsbündig; ist es zu eng, wird nur `left` gekürzt */
function alignRight(left, right, width) {
  if (!right) return cut(left, width);
  const room = Math.max(1, width - right.length - 1);
  return cut(`${cut(left, room).padEnd(room)} ${right}`, width);
}

/** Dauer des letzten erfolgreichen Laufs, sonst der Startwert; `null` = noch nie gemessen */
const estimateOf = (item, durations) => durations[item.id] ?? item.estimateMs ?? null;

/**
 * Geschätzte Zeit bis zur Rückfrage: offene Schritte der Phase `prepare` und der Rest des laufenden.
 * `unknown` nennt Schritte ohne Messung
 */
export function remaining(items, durations, now) {
  const left = items.filter(
    (item) => item.phase === "prepare" && ["open", "running"].includes(item.status),
  );
  const known = left.filter((item) => estimateOf(item, durations) !== null);
  const rest = (item) =>
    Math.max(0, estimateOf(item, durations) - (item.startedAt === null ? 0 : now - item.startedAt));
  return {
    pending: left.length > 0,
    ms: known.reduce((sum, item) => sum + rest(item), 0),
    unknown: left.filter((item) => !known.includes(item)).map((item) => item.label),
  };
}

function bar(fraction) {
  const filled = Math.floor(fraction * BAR_WIDTH);
  return "█".repeat(filled) + "░".repeat(BAR_WIDTH - filled);
}

function counted({ done, total }, unit) {
  return `${`${done}/${total}`.padStart(String(total).length * 2 + 1)} ${unit}`;
}

/** Fortschritt des laufenden Schritts: gezählt, sonst aus der letzten Dauer geschätzt (`~`) */
function runningDetail(item, durations, now) {
  if (item.progress?.total) {
    const { done, total } = item.progress;
    return `${bar(Math.min(1, done / total))}  ${counted(item.progress, item.unit)}`;
  }
  const estimate = estimateOf(item, durations);
  if (!estimate) return "";
  const fraction = Math.min(MAX_ESTIMATE, (now - item.startedAt) / estimate);
  return `${bar(fraction)}  ~${Math.floor(fraction * 100)} %`;
}

function detail(item, durations, now) {
  if (item.status === "skipped") return item.reason;
  if (item.status === "running") return runningDetail(item, durations, now);
  return item.progress ? counted(item.progress, item.unit) : "";
}

function itemLine(item, state, width, now) {
  const text = detail(item, state.durations, now);
  const left = `${SYMBOL[item.status]} ${item.label.padEnd(LABEL_WIDTH)} ${text}`.trimEnd();
  if (item.status === "running") return alignRight(left, clock(now - item.startedAt), width);
  return alignRight(left, item.durationMs === null ? "" : duration(item.durationMs), width);
}

function headerLine(state, width, now) {
  const { pending, ms, unknown } = remaining(state.items, state.durations, now);
  const without = unknown.length ? ` ohne ${unknown.join(", ")}` : "";
  const rest = pending ? ` · noch ca. ${clock(ms)}${without} bis zur Rückfrage` : "";
  return alignRight(state.heading, `${clock(now - state.startedAt)}${rest}`, width);
}

/**
 * Zeilen der Checkliste, höchstens `width` Zeichen breit. Mit `state.view` nur die Schritte dieser Phase
 * ohne Kopfzeile (nach der Rückfrage)
 */
export function renderChecklist(state, { width, now }) {
  const lineWidth = Math.min(width, LINE_WIDTH);
  const line = (item) => itemLine(item, state, lineWidth, now);
  const phase = (name) => state.items.filter((item) => item.phase === name).map(line);
  if (state.view) return phase(state.view);
  const separator = cut(`  ── ${state.separator} ──`, lineWidth);
  const header = headerLine(state, lineWidth, now);
  return [header, "", ...phase("prepare"), separator, ...phase("publish")];
}
