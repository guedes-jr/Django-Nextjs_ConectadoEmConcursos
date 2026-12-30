export type DayStep = { title: string; minutes: number; href: string };
type Day = { date: string; index: number; steps: DayStep[] };

const KEY = "study-day";
const today = () => new Date().toLocaleDateString("sv-SE");

/** The day in progress in this tab, or null when there is none or it is from another date. */
export function readDay(): Day | null {
  try {
    const day = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Day | null;
    return day && day.date === today() && day.steps[day.index] ? day : null;
  } catch { return null; }
}

export function endDay() { sessionStorage.removeItem(KEY); }

// Full navigation: the questions page reads its filters from the address only when it opens.
function open(day: Day) {
  sessionStorage.setItem(KEY, JSON.stringify(day));
  window.location.assign(day.steps[day.index].href);
}

export function startDay(steps: DayStep[]) { open({ date: today(), index: 0, steps }); }

export function nextStep(day: Day) {
  if (day.index + 1 < day.steps.length) return open({ ...day, index: day.index + 1 });
  endDay();
  window.location.assign("/dashboard");
}
