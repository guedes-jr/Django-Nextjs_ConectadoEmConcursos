import { http } from "@/lib/http";

export type PlanKind = "trilha" | "cronograma" | "ciclo";
export type StudyBlockKind = "theory" | "questions" | "review";
export type StudyBlock = {
  id: number;
  date: string;
  discipline: string;
  kind: StudyBlockKind;
  planned_minutes: number;
  actual_minutes: number;
  answered_questions: number;
  status: "pending" | "done" | "skipped";
  position: number;
  cycle_index: number | null;
};
export type StudyInterval = {
  id: number;
  plan_id: number | null;
  kind: "focus" | "break";
  minutes: number;
  started_at: string;
};
export type StudyPlan = {
  id: number;
  kind: PlanKind;
  title: string;
  goal: string;
  exam_date: string | null;
  disciplines: string[];
  discipline_colors: Record<string, string>;
  weekdays: number[];
  minutes_per_day: number;
  schedule: { weekday: number; disciplines: string[]; minutes: number }[];
  cycle: { discipline: string; minutes: number; kind: StudyBlockKind }[];
  reminder_enabled: boolean;
  reminder_time: string | null;
  active: boolean;
  week_start: string;
  blocks: StudyBlock[];
  review_due: number;
  today_cycle: { discipline: string; minutes: number; kind: StudyBlockKind; cycle_index: number | null; status: string }[];
  cycle_index: number;
  weekly_answers: number;
  weekly_correct: number;
  weekly_completed: number;
  weekly_planned: number;
  discipline_stats: {
    discipline: string;
    planned_minutes: number;
    actual_minutes: number;
    completed: number;
    total: number;
    answered: number;
    correct: number;
  }[];
};
export type PlanSummary = {
  id: number;
  kind: PlanKind;
  title: string;
  goal: string;
  exam_date: string | null;
  disciplines: string[];
  discipline_colors?: Record<string, string>;
  weekdays: number[];
  minutes_per_day: number;
  active: boolean;
  created_at: string;
  weekly_completed: number;
  weekly_planned: number;
  blocks_today: number;
};
export type PlanInput = {
  kind: PlanKind;
  title?: string;
  goal: string;
  exam_date: string | null;
  disciplines: string[];
  discipline_colors?: Record<string, string>;
  weekdays: number[];
  minutes_per_day: number;
  schedule?: { weekday: number; disciplines: string[]; minutes: number }[];
  cycle?: { discipline: string; minutes: number; kind: StudyBlockKind }[];
  reminder_enabled?: boolean;
  reminder_time?: string | null;
};
export type StudyAlerts = {
  blocks_today: number;
  reviews_due: number;
  exam_in_days: number | null;
  reminder_time: string | null;
  plans: number;
  referrals: boolean;
  essays: boolean;
  can_subscribe: boolean;
  plan_ending: { plan: string; days: number; ended: boolean; trial: boolean } | null;
};

const BLOCK_URL = (planId: number) => `/api/study-plans/${planId}/blocks`;

export async function getStudyPlans() {
  const response = await http.get<PlanSummary[]>("/api/study-plans/");
  return response.data;
}
export async function getStudyPlan(id: number, week = 0) {
  const response = await http.get<StudyPlan>(`/api/study-plans/${id}/`, { params: { week } });
  return response.data;
}
export async function createStudyPlan(input: PlanInput) {
  const response = await http.post<StudyPlan>("/api/study-plans/", input);
  return response.data;
}
export async function updateStudyPlan(id: number, input: PlanInput) {
  const response = await http.patch<StudyPlan>(`/api/study-plans/${id}/`, input);
  return response.data;
}
export async function deleteStudyPlan(id: number) {
  await http.delete(`/api/study-plans/${id}/`);
}
export async function updateStudyBlock(
  planId: number,
  id: number,
  data: Partial<Pick<StudyBlock, "date" | "status" | "planned_minutes">>,
) {
  const response = await http.patch<Pick<StudyBlock, "id" | "status" | "date" | "planned_minutes">>(
    `${BLOCK_URL(planId)}/${id}/`,
    data,
  );
  return response.data;
}
export async function recordStudySession(planId: number, id: number, minutes: number) {
  const response = await http.post<{ status: string; actual_minutes: number }>(
    `${BLOCK_URL(planId)}/${id}/sessions/`,
    { minutes },
  );
  return response.data;
}
export async function replanStudy(planId: number) {
  const response = await http.post<{ rescheduled: number; plan: StudyPlan }>(`/api/study-plans/${planId}/replan/`);
  return response.data;
}
export type StudyTarget = { syllabus: number; concurso: number; title: string; role: string; exam_date: string | null; days_left: number | null };
export type TodayTask = {
  kind: "review" | "plan" | "weak" | "new_topic" | "start";
  minutes: number;
  discipline: string | null;
  topic: string | null;
  plan: number | null;
  block_kind: StudyBlockKind | null;
  questions: number | null;
  accuracy: number | null;
  total: number | null;
  syllabus: number | null;
};
export type Today = {
  minutes: number;
  planned_minutes: number;
  tasks: TodayTask[];
  left_blocks: number;
  answered_today: number;
  has_plan: boolean;
  target: StudyTarget | null;
  syllabi_available: boolean;
};
export type SyllabusStatus = "mastered" | "reinforce" | "in_progress" | "not_started";
export type SyllabusItem = {
  id: number;
  discipline: string;
  name: string;
  topics: { discipline: string; name: string; questions: number }[];
  available_questions: number;
  /** Presentes apenas quando o plano inclui o progresso no edital. */
  theory_done?: boolean;
  answered?: number;
  accuracy?: number | null;
  status?: SyllabusStatus;
};
export type SyllabusDetail = { id: number; role: string; concurso: { id: number; title: string }; progress_enabled: boolean; target: StudyTarget | null; items: SyllabusItem[] };

export async function getToday() { return (await http.get<Today>("/api/today/")).data; }
export async function listConcursoSyllabi(concurso: number) { return (await http.get<{ id: number; role: string; items: number; disciplines: number }[]>(`/api/concursos/${concurso}/syllabi/`)).data; }
export async function getSyllabus(id: number) { return (await http.get<SyllabusDetail>(`/api/syllabi/${id}/`)).data; }
export async function setTheory(item: number, done: boolean) { await http.put(`/api/syllabus-items/${item}/theory/`, { done }); }
export async function setStudyTarget(syllabus: number, exam_date: string | null) { return (await http.put<StudyTarget>("/api/study-target/", { syllabus, exam_date })).data; }
export async function clearStudyTarget() { await http.delete("/api/study-target/"); }
/** Abre as questões já filtradas, sem herdar os filtros salvos no navegador. */
export function practiceHref(discipline: string | null, topic?: string | null) {
  const params = new URLSearchParams();
  if (discipline) params.set("discipline", discipline);
  if (topic) params.set("topic", topic);
  return `/questions${params.size ? `?${params}` : ""}`;
}

export async function getStudyAlerts() {
  const response = await http.get<StudyAlerts>("/api/study-alerts/");
  return response.data;
}
export async function listIntervals() {
  const response = await http.get<StudyInterval[]>("/api/study-intervals/");
  return response.data;
}
export async function createInterval(data: { plan_id?: number; kind: "focus" | "break"; minutes: number }) {
  const response = await http.post<StudyInterval>("/api/study-intervals/", data);
  return response.data;
}

export const KIND_LABELS: Record<PlanKind, string> = {
  trilha: "Trilha semanal",
  cronograma: "Cronograma de Estudos",
  ciclo: "Ciclo de Estudos",
};
export const WEEKDAY_LABELS = [
  "Domingo",
  "Segunda-feira",
  "Terça-feira",
  "Quarta-feira",
  "Quinta-feira",
  "Sexta-feira",
  "Sábado",
];
export const WEEKDAY_SHORT = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
export const BLOCK_KIND_LABELS: Record<StudyBlockKind, string> = {
  theory: "Teoria",
  questions: "Questões",
  review: "Revisão",
};
