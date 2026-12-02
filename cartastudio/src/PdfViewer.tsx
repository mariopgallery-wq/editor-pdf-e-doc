import { useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { Annotation, ToolMode } from './types';

(pdfjsLib as any).GlobalWorkerOptions.workerSrc = workerSrc;

type PdfDoc = any;

interface PdfAnalysis {
  pages: number;
  textCharacters: number;
  formFields: number;
  metadataTitle?: string;
  producer?: string;
}

interface Props {
  bytes: ArrayBuffer;
  annotations: Annotation[];
  activeTool: ToolMode;
  selectedId: string | null;
  formValues: Record<string, string | boolean>;
  onFormChange: (fieldName: string, value: string | boolean) => void;
  onPlace: (page: number, x: number, y: number, pageWidth: number, pageHeight: number) => void;
  onSelect: (id: string | null) => void;
  onLoaded: (analysis: PdfAnalysis) => void;
}

function AnnotationMark({
  annotation,
  pageWidth,
  pageHeight,
  scale,
  selected,
  onSelect
}: {
  annotation: Annotation;
  pageWidth: number;
  pageHeight: number;
  scale: number;
  selected: boolean;
  onSelect: (id: string) => void;
}) {
  const fontFamily = annotation.font === 'TimesRoman' ? 'Georgia, serif' : annotation.font === 'Courier' ? 'monospace' : 'Arial, sans-serif';
  let displayFontSize = annotation.fontSize * scale;
  if (annotation.kind !== 'text' && typeof document !== 'undefined') {
    const measureCanvas = document.createElement('canvas');
    const measureContext = measureCanvas.getContext('2d');
    if (measureContext) {
      const availableWidth = Math.max(4, annotation.w * pageWidth - 6);
      const previewText = annotation.text.replace(/[\r\n]+/g, ' ');
      measureContext.font = `${displayFontSize}px ${fontFamily}`;
      while (measureContext.measureText(previewText).width > availableWidth && displayFontSize > 1) {
        displayFontSize = Math.max(1, displayFontSize - 0.5 * scale);
        measureContext.font = `${displayFontSize}px ${fontFamily}`;
      }
    }
  }
  const style = {
    left: `${annotation.x * pageWidth}px`,
    top: `${annotation.y * pageHeight}px`,
    width: `${annotation.w * pageWidth}px`,
    height: `${annotation.h * pageHeight}px`,
    fontSize: `${displayFontSize}px`,
    lineHeight: `${displayFontSize * 1.22}px`,
    color: annotation.color,
    fontFamily,
    textAlign: annotation.align,
    borderBottom: annotation.kind === 'field' || annotation.underline ? `1px solid ${annotation.color}` : undefined
  } as CSSProperties;

  return (
    <div
      className={`annotation-mark ${selected ? 'is-selected' : ''} ${annotation.kind === 'field' ? 'is-field' : ''} ${annotation.kind === 'cell' ? 'is-cell' : ''}`}
      style={style}
      onPointerDown={(event) => { event.stopPropagation(); onSelect(annotation.id); }}
      onClick={(event) => { event.stopPropagation(); onSelect(annotation.id); }}
      title={`${annotation.kind === 'field' ? 'Campo compilabile' : annotation.kind === 'cell' ? 'Cella tabella' : 'Testo'} · pagina ${annotation.page}`}
    >
      <span>{annotation.text || ' '}</span>
      {selected && <i className="annotation-handle" />}
    </div>
  );
}

interface FormWidgetData {
  id: string;
  fieldName: string;
  fieldType: string;
  fieldValue: any;
  buttonValue?: string;
  checkBox?: boolean;
  radioButton?: boolean;
  pushButton?: boolean;
  multiLine?: boolean;
  readOnly?: boolean;
  options: { value: string; label: string }[];
  left: number;
  top: number;
  width: number;
  height: number;
}

function FormWidget({ widget, value, onChange }: {
  widget: FormWidgetData;
  value: string | boolean | undefined;
  onChange: (fieldName: string, value: string | boolean) => void;
}) {
  const common = {
    style: { left: widget.left, top: widget.top, width: Math.max(widget.width, 12), height: Math.max(widget.height, 12) },
    onPointerDown: (event: ReactPointerEvent) => event.stopPropagation(),
    onClick: (event: ReactMouseEvent) => event.stopPropagation(),
    disabled: widget.readOnly || widget.fieldType === 'Sig' || widget.pushButton,
    title: widget.fieldName
  };
  if (widget.fieldType === 'Tx') {
    const textValue = typeof value === 'string' ? value : String(widget.fieldValue ?? '');
    if (widget.multiLine || widget.height > widget.width * 0.55) {
      return <textarea className="native-widget native-widget-textarea" {...common} value={textValue} onChange={event => onChange(widget.fieldName, event.target.value)} />;
    }
    return <input className="native-widget native-widget-text" {...common} type="text" value={textValue} onChange={event => onChange(widget.fieldName, event.target.value)} />;
  }
  if (widget.fieldType === 'Ch') {
    const selected = typeof value === 'string' ? value : String(widget.fieldValue ?? '');
    return (
      <select className="native-widget native-widget-select" {...common} value={selected} onChange={event => onChange(widget.fieldName, event.target.value)}>
        <option value="">—</option>
        {widget.options.map((option, index) => <option key={`${option.value}-${index}`} value={option.value}>{option.label}</option>)}
      </select>
    );
  }
  if (widget.fieldType === 'Btn' && widget.checkBox) {
    const raw = value ?? widget.fieldValue;
    const checked = typeof raw === 'boolean' ? raw : !['', 'Off', '/Off', 'No', 'False', '0'].includes(String(raw));
    return <input className="native-widget native-widget-check" {...common} type="checkbox" checked={checked} onChange={event => onChange(widget.fieldName, event.target.checked)} />;
  }
  if (widget.fieldType === 'Btn' && widget.radioButton) {
    const selected = typeof value === 'string' ? value : String(widget.fieldValue ?? '');
    return <input className="native-widget native-widget-radio" {...common} type="radio" name={`pdf-${widget.fieldName}`} checked={selected === String(widget.buttonValue ?? '')} onChange={() => onChange(widget.fieldName, String(widget.buttonValue ?? ''))} />;
  }
  return <div className="native-widget-unsupported" style={{ left: widget.left, top: widget.top, width: Math.max(widget.width, 12), height: Math.max(widget.height, 12) }} title={`${widget.fieldName}: campo non modificabile in questa versione`}>{widget.fieldType === 'Sig' ? 'Firma digitale' : 'Campo non supportato'}</div>;
}

function PdfPage({
  doc,
  pageNumber,
  annotations,
  activeTool,
  selectedId,
  formValues,
  onFormChange,
  onPlace,
  onSelect
}: {
  doc: PdfDoc;
  pageNumber: number;
  annotations: Annotation[];
  activeTool: ToolMode;
  selectedId: string | null;
  formValues: Record<string, string | boolean>;
  onFormChange: (fieldName: string, value: string | boolean) => void;
  onPlace: Props['onPlace'];
  onSelect: Props['onSelect'];
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textLayerRef = useRef<HTMLDivElement>(null);
  const [dimensions, setDimensions] = useState<{ width: number; height: number; scale: number; baseWidth: number; baseHeight: number } | null>(null);
  const [formWidgets, setFormWidgets] = useState<FormWidgetData[]>([]);

  useEffect(() => {
    let cancelled = false;
    let renderTask: any;
    let pageProxy: any;
    async function renderPage() {
      try {
        pageProxy = await doc.getPage(pageNumber);
        if (cancelled) return;
        const base = pageProxy.getViewport({ scale: 1 });
        const scale = Math.min(1.35, 860 / base.width);
        const viewport = pageProxy.getViewport({ scale });
        const canvas = canvasRef.current;
        if (!canvas) return;
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        canvas.width = Math.ceil(viewport.width * dpr);
        canvas.height = Math.ceil(viewport.height * dpr);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;
        const context = canvas.getContext('2d', { alpha: false });
        if (!context) throw new Error('Canvas non disponibile.');
        context.setTransform(dpr, 0, 0, dpr, 0, 0);
        renderTask = pageProxy.render({ canvasContext: context, viewport, background: '#ffffff' });
        await renderTask.promise;
        if (cancelled) return;
        setDimensions({ width: viewport.width, height: viewport.height, scale, baseWidth: base.width, baseHeight: base.height });

        // Selectable text layer: text is invisible because the canvas already contains the glyphs.
        const [textContent, annotationsOnPage] = await Promise.all([pageProxy.getTextContent(), pageProxy.getAnnotations({ intent: 'display' })]);
        if (cancelled || !textLayerRef.current) return;
        const layer = textLayerRef.current;
        layer.replaceChildren();
        for (const item of textContent.items as any[]) {
          if (!item.str) continue;
          const transform = item.transform as number[];
          const fontSize = Math.hypot(transform[2], transform[3]) * scale;
          const left = transform[4] * scale;
          const top = viewport.height - transform[5] * scale - fontSize;
          const span = document.createElement('span');
          span.textContent = item.str;
          span.style.left = `${left}px`;
          span.style.top = `${top}px`;
          span.style.fontSize = `${Math.max(1, fontSize)}px`;
          span.style.fontFamily = 'sans-serif';
          span.style.width = `${Math.max(item.width * scale, 1)}px`;
          span.style.height = `${Math.max(fontSize * 1.3, 1)}px`;
          span.style.transform = 'scaleX(1)';
          layer.appendChild(span);
        }
        const widgets = (annotationsOnPage as any[]).filter(item => item.fieldName && item.fieldType && Array.isArray(item.rect)).map(item => {
          const rect = viewport.convertToViewportRectangle(item.rect);
          const left = Math.min(rect[0], rect[2]);
          const top = Math.min(rect[1], rect[3]);
          return {
            id: String(item.id || `${pageNumber}-${item.fieldName}`),
            fieldName: String(item.fieldName),
            fieldType: String(item.fieldType),
            fieldValue: item.fieldValue,
            buttonValue: item.buttonValue,
            checkBox: Boolean(item.checkBox),
            radioButton: Boolean(item.radioButton),
            pushButton: Boolean(item.pushButton),
            multiLine: Boolean(item.multiLine),
            readOnly: Boolean(item.readOnly),
            options: Array.isArray(item.options) ? item.options.map((option: any) => typeof option === 'string' ? { value: option, label: option } : { value: String(option.exportValue ?? option.value ?? option.displayValue ?? ''), label: String(option.displayValue ?? option.label ?? option.value ?? '') }) : [],
            left, top, width: Math.abs(rect[2] - rect[0]), height: Math.abs(rect[3] - rect[1])
          } as FormWidgetData;
        });
        if (!cancelled) setFormWidgets(widgets);
      } catch (error) {
        if (!cancelled) console.error(`Errore rendering pagina ${pageNumber}`, error);
      }
    }
    void renderPage();
    return () => {
      cancelled = true;
      try { renderTask?.cancel(); } catch { /* rendering già terminato */ }
    };
  }, [doc, pageNumber]);

  const pageAnnotations = useMemo(() => annotations.filter(item => item.page === pageNumber), [annotations, pageNumber]);

  const handlePageClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!dimensions) return;
    if (activeTool === 'select') {
      onSelect(null);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (event.clientX - rect.left) / dimensions.width));
    const y = Math.max(0, Math.min(1, (event.clientY - rect.top) / dimensions.height));
    onPlace(pageNumber, x, y, dimensions.baseWidth, dimensions.baseHeight);
  };

  return (
    <section className="pdf-page-shell">
      <div className="page-number-label">PAGINA {pageNumber}</div>
      <div className={`pdf-page ${activeTool !== 'select' ? 'tool-active' : ''}`} onClick={handlePageClick} style={dimensions ? { width: dimensions.width, height: dimensions.height } : undefined}>
        <canvas ref={canvasRef} />
        {dimensions && (
          <>
            <div className="pdf-text-layer" ref={textLayerRef} aria-hidden="true" />
            <div className="native-form-layer">
              {formWidgets.map(widget => <FormWidget key={widget.id} widget={widget} value={formValues[widget.fieldName]} onChange={onFormChange} />)}
            </div>
            <div className="annotation-layer">
              {pageAnnotations.map(annotation => (
                <AnnotationMark
                  key={annotation.id}
                  annotation={annotation}
                  pageWidth={dimensions.width}
                  pageHeight={dimensions.height}
                  scale={dimensions.scale}
                  selected={selectedId === annotation.id}
                  onSelect={onSelect}
                />
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

export default function PdfViewer(props: Props) {
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pageCount, setPageCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    let loadingTask: any;
    async function load() {
      setDoc(null);
      setError(null);
      setPageCount(0);
      try {
        loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(props.bytes) });
        const loaded = await loadingTask.promise;
        if (cancelled) { await loaded.destroy(); return; }
        setDoc(loaded);
        setPageCount(loaded.numPages);
        let textCharacters = 0;
        let formFields = 0;
        for (let pageNumber = 1; pageNumber <= loaded.numPages; pageNumber++) {
          if (cancelled) return;
          const page = await loaded.getPage(pageNumber);
          const [textContent, pageAnnotations] = await Promise.all([page.getTextContent(), page.getAnnotations({ intent: 'display' })]);
          textCharacters += (textContent.items as any[]).reduce((sum, item) => sum + (item.str?.length || 0), 0);
          formFields += pageAnnotations.filter((item: any) => item.fieldType || item.subtype === 'Widget').length;
        }
        const metadata = await loaded.getMetadata().catch(() => null);
        if (!cancelled) props.onLoaded({
          pages: loaded.numPages,
          textCharacters,
          formFields,
          metadataTitle: metadata?.info?.Title || undefined,
          producer: metadata?.info?.Producer || undefined
        });
      } catch (loadError: any) {
        if (!cancelled) setError(loadError?.message || 'Impossibile leggere il PDF.');
      }
    }
    void load();
    return () => {
      cancelled = true;
      try { loadingTask?.destroy(); } catch { /* caricamento già chiuso */ }
    };
  }, [props.bytes]);

  if (error) return <div className="viewer-message error-message"><strong>Impossibile aprire il documento</strong><span>{error}</span></div>;
  if (!doc) return <div className="viewer-message"><div className="spinner" /><strong>Analisi del documento in corso…</strong><span>Verifica delle pagine, del testo e dei campi già presenti.</span></div>;

  return (
    <div className="pdf-pages">
      <div className="document-page-count">{pageCount} {pageCount === 1 ? 'pagina' : 'pagine'}</div>
      {Array.from({ length: pageCount }, (_, index) => (
        <PdfPage
          key={index + 1}
          doc={doc}
          pageNumber={index + 1}
          annotations={props.annotations}
          activeTool={props.activeTool}
          selectedId={props.selectedId}
          formValues={props.formValues}
          onFormChange={props.onFormChange}
          onPlace={props.onPlace}
          onSelect={props.onSelect}
        />
      ))}
    </div>
  );
}
