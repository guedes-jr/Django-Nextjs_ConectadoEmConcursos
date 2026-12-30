import { http } from "@/lib/http";


export type Question = {
  id: number;
  exam_id: number | null;
  exam_title: string | null;
  exam_role: string | null;
  exam_institution: string | null;
  discipline: string;
  /** Assunto dentro da disciplina. Vazio = questão ainda não classificada. */
  topic?: string;
  banca: string;
  year: number;
  support_text?: {id:number;title:string;content:string;reference:string} | null;
  statement: string;
  options: string[];
  is_favorite: boolean;
  comment_count: number;
  explanation: string | null;
  /** Crédito da fonte, só quando a licença exige. Vazio = não mostrar nada. */
  attribution?: string;
  source_url?: string;
  latest_answer: number | null;
  latest_is_correct: boolean | null;
  is_marked: boolean;
  review_due: boolean;
  next_review_at: string | null;
};

export type AnswerResult = {
  attempt_id: number;
  selected_answer: number;
  correct_answer: number;
  is_correct: boolean;
  explanation: string;
  next_review_at: string;
};

export type QuestionComment = {
  id: number;
  author: string;
  content: string;
  created_at: string;
  updated_at: string;
  is_owner: boolean;
};

export type QuestionTopic = { discipline: string; topic: string };

/** Assuntos da disciplina escolhida, ou de todas quando não há disciplina. */
export function topicsFor(topics: QuestionTopic[], discipline: string) {
  return [...new Set(topics.filter((item) => !discipline || item.discipline === discipline).map((item) => item.topic))];
}

export type QuestionFilters = {
  search?: string;
  discipline?: string;
  topic?: string;
  banca?: string;
  year?: string;
  favorites?: boolean;
  exam?: number;
  question?: number;
  progress?: "all" | "unanswered" | "correct" | "incorrect" | "review" | "mistakes";
  page?: number;
  page_size?: number;
};

export type QuestionPage = {
  count: number;
  next: string | null;
  previous: string | null;
  results: Question[];
};

export async function listQuestions(filters: QuestionFilters = {}) {
  const response = await http.get<QuestionPage>("/api/questions/", { params: filters });
  return response.data;
}

export async function listQuestionDisciplines() {
  const response = await http.get<string[]>("/api/questions/disciplines/");
  return response.data;
}

export async function listQuestionFacets() {
  const response = await http.get<{ disciplines: string[]; topics?: QuestionTopic[]; bancas: string[]; years: number[]; true_false?: number }>(
    "/api/questions/facets/"
  );
  return response.data;
}

export type Mistakes = {
  redo: number; waiting: number; learned: number;
  disciplines: { name: string; total: number; topics: { name: string; total: number }[] }[];
};

export async function getMistakes() {
  return (await http.get<Mistakes>("/api/mistakes/")).data;
}

export async function answerQuestion(questionId: number, selectedAnswer: number) {
  const response = await http.post<AnswerResult>(`/api/questions/${questionId}/answer/`, {
    selected_answer: selectedAnswer,
  });
  return response.data;
}

export type SimulationResult = Omit<
  AnswerResult,
  "attempt_id" | "selected_answer" | "next_review_at"
> & {
  question_id: number;
  attempt_id: number | null;
  selected_answer: number | null;
  next_review_at: string | null;
};

export async function submitSimulation(answers: { question_id: number; selected_answer: number }[]) {
  const response = await http.post<{ results: SimulationResult[] }>(
    "/api/questions/submit-simulation/", { answers }
  );
  return response.data.results;
}

export async function toggleReview(questionId: number) {
  const response = await http.post<{ is_marked: boolean; review_due: boolean; next_review_at: string | null }>(
    `/api/questions/${questionId}/review/`
  );
  return response.data;
}

export async function toggleFavorite(questionId: number) {
  const response = await http.post<{ is_favorite: boolean }>(
    `/api/questions/${questionId}/favorite/`
  );
  return response.data;
}

export async function getNote(questionId: number) {
  const response = await http.get<{ content: string }>(`/api/questions/${questionId}/note/`);
  return response.data.content;
}

export async function saveNote(questionId: number, content: string) {
  const response = await http.put<{ content: string }>(`/api/questions/${questionId}/note/`, {
    content,
  });
  return response.data.content;
}

export async function listComments(questionId: number) {
  const response = await http.get<QuestionComment[]>(`/api/questions/${questionId}/comments/`);
  return response.data;
}

export async function createComment(questionId: number, content: string) {
  const response = await http.post<QuestionComment>(`/api/questions/${questionId}/comments/`, {
    content,
  });
  return response.data;
}

export async function deleteComment(commentId: number) {
  await http.delete(`/api/comments/${commentId}/`);
}

export async function reportQuestion(questionId: number, description: string) {
  await http.post(`/api/questions/${questionId}/report/`, { description });
}

export async function requestExplanation(questionId: number) {
  await http.post(`/api/questions/${questionId}/request-explanation/`);
}
