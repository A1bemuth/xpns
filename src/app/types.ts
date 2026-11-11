import type { Draft, Expense, Filters } from "../model";
import type { ConflictError } from "../repository";
export type Modal =
  | "period"
  | "category-filter"
  | "category-edit"
  | "date-edit"
  | "discard"
  | "delete"
  | "change-code"
  | "sessions"
  | "logout"
  | null;
export type Navigate = (path: string, replace?: boolean) => void;

export type SceneState = {
  route?: string;
  filters?: Filters;
  draft?: Draft;
  original?: Expense;
  conflict?: ConflictError;
  saveError?: string;
  modal?: Modal;
  loginCode?: string;
  loginError?: string;
  checking?: boolean;
  loading?: boolean;
};
