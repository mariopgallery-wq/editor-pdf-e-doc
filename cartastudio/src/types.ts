export type ToolMode = 'select' | 'text' | 'field' | 'cell';
export type AnnotationKind = 'text' | 'field' | 'cell';
export type FontName = 'Helvetica' | 'TimesRoman' | 'Courier';
export type TextAlign = 'left' | 'center' | 'right';

export interface Annotation {
  id: string;
  page: number;
  kind: AnnotationKind;
  x: number; // normalized from left edge
  y: number; // normalized from top edge
  w: number;
  h: number;
  text: string;
  fontSize: number; // PDF points
  font: FontName;
  color: string;
  align: TextAlign;
  underline: boolean;
}

export interface Project {
  id: string;
  name: string;
  sourceName: string;
  sourceType: 'pdf' | 'word';
  originalBytes: ArrayBuffer;
  pdfBytes: ArrayBuffer;
  annotations: Annotation[];
  formValues: Record<string, string | boolean>;
  createdAt: number;
  updatedAt: number;
}

export interface PdfPageInfo {
  pageNumber: number;
  width: number;
  height: number;
}
