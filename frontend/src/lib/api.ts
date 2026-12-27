import type { JSONContent } from "@tiptap/react";

export interface Source {
  url?: string;
  title?: string;
  snippet?: string;
}

export interface DraftSummary {
  id: string;
  title: string;
  word_count: number;
  version: number;
  created_at: string;
  updated_at: string;
}

export interface NewDraft {
  title: string;
  content: JSONContent;
  word_count: number;
  topic: string | null;
  sources: Source[];
  quality_score: number | null;
}

export const BLANK: NewDraft = {
  title: "",
  content: { type: "doc", content: [{ type: "paragraph" }] },
  word_count: 0,
  topic: null,
  sources: [],
  quality_score: null,
};

export type Draft = DraftSummary & NewDraft;

export interface ArticleRequest {
  topic: string;
  user_requirements: string;
  target_audience: string;
  tone: string;
  word_count: number;
}

export interface Article {
  topic: string;
  title: string;
  content: string;
  sources: Source[];
  quality_score: number | null;
  execution_time: Record<string, number>;
}

export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function errorDetail(data: unknown): string {
  const detail = (data as { detail?: unknown } | null)?.detail;
  if (typeof detail === "string" && detail) return detail;
  if (Array.isArray(detail) && detail.length) {
    return detail.map((issue: { loc?: unknown[]; msg: string }) => {
      const field = (issue.loc ?? []).filter((part) => part !== "body").join(".");
      return field ? `${field}: ${issue.msg}` : issue.msg;
    }).join("; ");
  }
  return "Something went wrong. Please try again.";
}

async function request<Result>(path: string, method = "GET", body?: unknown): Promise<Result> {
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "Could not reach the server. Check that it is running, then try again.");
  }
  if (response.status === 204) return undefined as Result;
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(response.status, errorDetail(data));
  if (data === null) throw new ApiError(response.status, "The server returned an unreadable response.");
  return data as Result;
}

export const api = {
  generate: (body: ArticleRequest) => request<Article>("/generate", "POST", body),
  listDrafts: () => request<DraftSummary[]>("/drafts"),
  getDraft: (id: string) => request<Draft>(`/drafts/${id}`),
  createDraft: (draft: NewDraft) => request<Draft>("/drafts", "POST", draft),
  saveDraft: (id: string, draft: Pick<Draft, "title" | "content" | "word_count" | "version">) =>
    request<DraftSummary>(`/drafts/${id}`, "PUT", draft),
  deleteDraft: (id: string) => request<void>(`/drafts/${id}`, "DELETE"),
};
