export type HighlighterColorHint =
  | 'auto'
  | 'amarillo'
  | 'verde'
  | 'rosa'
  | 'naranja'
  | 'azul';

export interface RouteItem {
  id: string;
  rawText: string;
  elementType: string;
  needsReview: boolean;
  reviewReason: string;
  pageNumber?: number;
}

export interface RouteSection {
  id: string;
  label: string;
  kind: 'tramo' | 'subtramo';
  pageNumber?: number;
  items: RouteItem[];
}

export interface ExtractedItemResponse {
  rawText: string;
  elementType: string;
  needsReview: boolean;
  reviewReason: string;
}

export interface ExtractedSectionResponse {
  label: string;
  kind: 'tramo' | 'subtramo';
  isContinuation: boolean;
  items: ExtractedItemResponse[];
}

export interface AnalyzePageResponse {
  pageNumber: number;
  pageSummary: string;
  sections: ExtractedSectionResponse[];
}

export interface PageState {
  pageNumber: number;
  status: 'idle' | 'analyzing' | 'done' | 'error';
  rotation: 0 | 90 | 180 | 270;
  summary?: string;
  error?: string;
}
