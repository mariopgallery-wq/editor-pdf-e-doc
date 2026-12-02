import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter, AlignLeft, AlignRight, ArrowDownToLine, Check, CircleHelp,
  FilePlus2, FileText, Grid2X2, HardDrive, Info, MousePointer2,
  Save, ScanText, Settings2, ShieldCheck, Trash2, Type, Upload, X
} from 'lucide-react';
import PdfViewer from './PdfViewer';
import { deleteProject, listProjects, saveProject } from './storage';
import { exportAnnotatedPdf } from './exportPdf';
import type { Annotation, FontName, Project, TextAlign, ToolMode } from './types';
import './styles.css';

const WORD_EXTENSIONS = new Set(['.doc', '.docx', '.docm', '.dot', '.dotx', '.odt', '.rtf']);
const MAX_FILE_SIZE = 50 * 1024 * 1024;

function extensionOf(name: string) {
  const match = name.toLowerCase().match(/\.[a-z0-9]+$/);
  return match?.[0] || '';
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}

function newId() {
  return globalThis.crypto?.randomUUID?.() || `cs-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

type Notice = { tone: 'success' | 'error' | 'info'; text: string } | null;

function App() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [savedProjects, setSavedProjects] = useState<Project[]>([]);
  const [tool, setTool] = useState<ToolMode>('select');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const [analysis, setAnalysis] = useState<{ pages: number; textCharacters: number; formFields: number; metadataTitle?: string; producer?: string } | null>(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'idle'>('idle');

  const annotations = project?.annotations ?? [];
  const selectedAnnotation = useMemo(() => annotations.find(item => item.id === selectedId) || null, [annotations, selectedId]);

  const refreshProjects = useCallback(async () => {
    try { setSavedProjects(await listProjects()); }
    catch (error: any) { setNotice({ tone: 'error', text: error?.message || 'Archivio locale non disponibile.' }); }
  }, []);

  useEffect(() => { void refreshProjects(); }, [refreshProjects]);

  useEffect(() => {
    if (!project) return;
    setSaveState('saving');
    const timer = window.setTimeout(async () => {
      try {
        const updated = { ...project, updatedAt: Date.now() };
        await saveProject(updated);
        setProject(current => current?.id === updated.id ? { ...current, updatedAt: updated.updatedAt } : current);
        setSaveState('saved');
        await refreshProjects();
      } catch (error: any) {
        setSaveState('idle');
        setNotice({ tone: 'error', text: error?.message || 'Salvataggio locale non riuscito.' });
      }
    }, 500);
    return () => window.clearTimeout(timer);
  }, [project?.id, project?.annotations, project?.formValues, project?.name, refreshProjects]);

  const importFile = async (file?: File) => {
    if (!file) return;
    if (file.size > MAX_FILE_SIZE) {
      setNotice({ tone: 'error', text: 'Il file supera il limite locale di 50 MB.' });
      return;
    }
    const extension = extensionOf(file.name);
    const isPdf = extension === '.pdf' || file.type === 'application/pdf';
    const isWord = WORD_EXTENSIONS.has(extension);
    if (!isPdf && !isWord) {
      setNotice({ tone: 'error', text: 'Formato non riconosciuto. Seleziona un PDF o un file Word supportato (DOC, DOCX, DOCM, DOT, ODT, RTF).' });
      return;
    }

    setBusy(true);
    setAnalysis(null);
    setSelectedId(null);
    try {
      const originalBytes = await file.arrayBuffer();
      let pdfBytes = originalBytes;
      if (isWord) {
        const formData = new FormData();
        formData.append('file', file, file.name);
        const response = await fetch('/api/convert', { method: 'POST', body: formData });
        if (!response.ok) {
          const payload = await response.json().catch(() => ({}));
          throw new Error(payload.error || `Conversione Word non riuscita (${response.status}).`);
        }
        pdfBytes = await response.arrayBuffer();
      }
      const nextProject: Project = {
        id: newId(),
        name: file.name.replace(/\.[^.]+$/, ''),
        sourceName: file.name,
        sourceType: isPdf ? 'pdf' : 'word',
        originalBytes,
        pdfBytes,
        annotations: [],
        formValues: {},
        createdAt: Date.now(),
        updatedAt: Date.now()
      };
      await saveProject(nextProject);
      setProject(nextProject);
      setTool('select');
      setNotice({ tone: 'success', text: isPdf ? 'PDF importato. Il file originale resta invariato.' : 'Documento Word convertito in PDF in locale. Il file Word originale è conservato.' });
      await refreshProjects();
    } catch (error: any) {
      setNotice({ tone: 'error', text: error?.message || 'Importazione non riuscita.' });
    } finally {
      setBusy(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const updateProject = (updater: (current: Project) => Project) => {
    setProject(current => current ? updater(current) : current);
  };

  const updateAnnotation = (id: string, patch: Partial<Annotation>) => {
    updateProject(current => ({ ...current, annotations: current.annotations.map(item => item.id === id ? { ...item, ...patch } : item) }));
  };

  const placeAnnotation = (page: number, x: number, y: number, pageWidth: number, pageHeight: number) => {
    if (!project) return;
    const kind = tool === 'field' ? 'field' : tool === 'cell' ? 'cell' : 'text';
    const widthPoints = kind === 'cell' ? 84 : kind === 'field' ? 190 : 260;
    const heightPoints = kind === 'text' ? 68 : 26;
    const normalizedWidth = Math.min(widthPoints / pageWidth, Math.max(0.06, 1 - x));
    const normalizedHeight = Math.min(heightPoints / pageHeight, 1);
    const top = Math.max(0, y - (heightPoints / 2) / pageHeight);
    const annotation: Annotation = {
      id: newId(),
      page,
      kind,
      x: Math.min(x, 1 - normalizedWidth),
      y: Math.min(top, 1 - normalizedHeight),
      w: normalizedWidth,
      h: normalizedHeight,
      text: kind === 'field' ? 'Nome e cognome' : kind === 'cell' ? '0' : 'Testo da inserire',
      fontSize: kind === 'text' ? 11 : 10,
      font: 'Helvetica',
      color: '#202833',
      align: 'left',
      underline: false
    };
    updateProject(current => ({ ...current, annotations: [...current.annotations, annotation] }));
    setSelectedId(annotation.id);
    setTool('select');
  };

  const openProject = (saved: Project) => {
    setProject(saved);
    setSelectedId(null);
    setTool('select');
    setAnalysis(null);
    setNotice({ tone: 'info', text: `Aperto “${saved.sourceName}” dall’archivio locale.` });
  };

  const removeProject = async (id: string) => {
    if (!window.confirm('Eliminare questo progetto dalla memoria locale? L’operazione non può essere annullata.')) return;
    await deleteProject(id);
    if (project?.id === id) { setProject(null); setAnalysis(null); setSelectedId(null); }
    await refreshProjects();
  };

  const exportPdf = async () => {
    if (!project) return;
    setBusy(true);
    try {
      const data = await exportAnnotatedPdf(project.pdfBytes, project.annotations, project.formValues || {});
      const outputBuffer = new ArrayBuffer(data.byteLength);
      new Uint8Array(outputBuffer).set(data);
      const blob = new Blob([outputBuffer], { type: 'application/pdf' });
      const base = project.name.replace(/[\\/:*?"<>|]+/g, '_') || 'documento';
      downloadBlob(blob, `${base}_compilato.pdf`);
      setNotice({ tone: 'success', text: 'PDF esportato. Il file di origine non è stato modificato.' });
    } catch (error: any) {
      setNotice({ tone: 'error', text: `Esportazione PDF non riuscita: ${error?.message || 'errore non specificato'}` });
    } finally { setBusy(false); }
  };

  const downloadOriginal = () => {
    if (!project) return;
    const type = project.sourceType === 'pdf' ? 'application/pdf' : 'application/octet-stream';
    downloadBlob(new Blob([project.originalBytes], { type }), project.sourceName);
  };

  const exportWorkFile = () => {
    if (!project) return;
    const payload = {
      format: 'cartastudio-project', version: 1,
      sourceName: project.sourceName,
      exportedAt: new Date().toISOString(),
      annotations: project.annotations,
      formValues: project.formValues || {}
    };
    downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), `${project.name || 'documento'}.cartastudio.json`);
    setNotice({ tone: 'success', text: 'Backup delle modifiche esportato. Per riaprire il documento completo conserva anche il file originale.' });
  };

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.key === 'Delete' || event.key === 'Backspace') && selectedId && !(event.target instanceof HTMLInputElement) && !(event.target instanceof HTMLTextAreaElement)) {
        event.preventDefault();
        updateProject(current => ({ ...current, annotations: current.annotations.filter(item => item.id !== selectedId) }));
        setSelectedId(null);
      }
      if (event.key === 'Escape') setSelectedId(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedId]);

  const toolOptions: { id: ToolMode; label: string; icon: typeof MousePointer2; hint: string }[] = [
    { id: 'select', label: 'Seleziona', icon: MousePointer2, hint: 'Seleziona e modifica un campo' },
    { id: 'text', label: 'Testo', icon: Type, hint: 'Inserisci un blocco di testo' },
    { id: 'field', label: 'Riga / campo', icon: FileText, hint: 'Scrivi su una riga preesistente' },
    { id: 'cell', label: 'Cella tabella', icon: Grid2X2, hint: 'Compila una cella o un valore' }
  ];

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-lockup">
          <div className="brand-mark"><FileText size={19} strokeWidth={2.2} /></div>
          <div><div className="brand-name">CartaStudio</div><div className="brand-subtitle">EDITOR DOCUMENTI LOCALE</div></div>
        </div>
        <div className="topbar-center">
          <span className="privacy-chip"><ShieldCheck size={14} /> I file restano sul dispositivo</span>
        </div>
        <div className="topbar-actions">
          <button className="button ghost small" onClick={() => setHelpOpen(true)}><CircleHelp size={15} /> Guida</button>
          <button className="button primary small" onClick={() => fileInputRef.current?.click()} disabled={busy}>
            <FilePlus2 size={16} /> Importa file
          </button>
          <input ref={fileInputRef} className="sr-only" type="file" accept=".pdf,.doc,.docx,.docm,.dot,.dotx,.odt,.rtf,application/pdf" onChange={event => void importFile(event.target.files?.[0])} />
        </div>
      </header>

      <div className="app-body">
        <aside className="library-panel">
          <div className="panel-heading"><span>ARCHIVIO LOCALE</span><HardDrive size={14} /></div>
          <button className="new-document-card" onClick={() => fileInputRef.current?.click()} disabled={busy}>
            <span className="new-doc-icon"><Upload size={19} /></span>
            <span><strong>Apri un documento</strong><small>PDF, Word e formati compatibili</small></span>
          </button>
          <div className="library-section-title">RECENTI <span>{savedProjects.length}</span></div>
          <div className="project-list">
            {savedProjects.length === 0 && <div className="empty-library">I documenti che apri vengono conservati qui, solo in questo browser.</div>}
            {savedProjects.map(item => (
              <div key={item.id} className={`project-list-item ${project?.id === item.id ? 'active' : ''}`}>
                <button className="project-open" onClick={() => openProject(item)} title={`Apri ${item.sourceName}`}>
                  <span className={`file-icon ${item.sourceType}`}><FileText size={17} /></span>
                  <span className="project-meta"><strong>{item.name}</strong><small>{item.sourceType === 'pdf' ? 'PDF' : 'Word → PDF'} · {new Date(item.updatedAt).toLocaleDateString('it-IT')}</small></span>
                </button>
                <button className="icon-button delete-project" onClick={() => void removeProject(item.id)} title="Elimina dalla memoria locale"><Trash2 size={14} /></button>
              </div>
            ))}
          </div>
          <div className="local-storage-note"><ShieldCheck size={15} /><span><strong>Memoria del browser</strong><br />I documenti sono salvati in IndexedDB. Svuotare i dati del browser può cancellarli.</span></div>
        </aside>

        <main className="workspace">
          {project ? (
            <>
              <div className="document-toolbar">
                <div className="document-title-group">
                  <div className="document-file-symbol"><FileText size={17} /></div>
                  <div className="document-title-wrap"><div className="document-title">{project.name}</div><div className="document-subtitle">{project.sourceName} <span>·</span> {formatBytes(project.originalBytes.byteLength)}</div></div>
                  <span className="source-pill">{project.sourceType === 'pdf' ? 'PDF originale' : 'Word convertito'}</span>
                </div>
                <div className="document-actions">
                  <span className={`save-status ${saveState}`}><span className="status-dot" />{saveState === 'saving' ? 'Salvataggio…' : saveState === 'saved' ? 'Salvato' : 'Locale'}</span>
                  <button className="button ghost small" onClick={downloadOriginal} title="Scarica il file originale senza modifiche"><ArrowDownToLine size={15} /> Originale</button>
                  <button className="button secondary small" onClick={exportWorkFile} title="Esporta un backup delle modifiche"><Save size={15} /> Backup</button>
                  <button className="button primary small" onClick={() => void exportPdf()} disabled={busy}><ArrowDownToLine size={15} /> Esporta PDF</button>
                </div>
              </div>

              <div className="editor-toolbar">
                <div className="tool-group">
                  {toolOptions.map(option => {
                    const Icon = option.icon;
                    return <button key={option.id} className={`tool-button ${tool === option.id ? 'active' : ''}`} onClick={() => { setTool(option.id); setSelectedId(null); }} title={option.hint}><Icon size={16} /><span>{option.label}</span></button>;
                  })}
                </div>
                <div className="toolbar-note"><ScanText size={15} /> Clicca sulla pagina per posizionare il campo</div>
                <button className="icon-button" onClick={() => setHelpOpen(true)} title="Suggerimenti"><Info size={16} /></button>
              </div>

              <div className="document-stage">
                <div className="page-canvas-area">
                  <PdfViewer
                    bytes={project.pdfBytes}
                    annotations={project.annotations}
                    activeTool={tool}
                    selectedId={selectedId}
                    formValues={project.formValues || {}}
                    onFormChange={(fieldName, value) => updateProject(current => ({ ...current, formValues: { ...(current.formValues || {}), [fieldName]: value } }))}
                    onPlace={placeAnnotation}
                    onSelect={setSelectedId}
                    onLoaded={setAnalysis}
                  />
                </div>
              </div>
              <div className="workspace-footer"><span><ShieldCheck size={13} /> Modifiche salvate localmente</span><span>{project.annotations.length} {project.annotations.length === 1 ? 'elemento aggiunto' : 'elementi aggiunti'}</span></div>
            </>
          ) : (
            <div className="welcome-screen">
              <div className="welcome-mark"><FileText size={30} /></div>
              <div className="eyebrow">EDITOR PDF E DOCUMENTI</div>
              <h1>Apri. Compila. Esporta.</h1>
              <p>Un’area di lavoro locale per compilare documenti, aggiungere testo su righe e inserire valori nelle tabelle, conservando il file originale.</p>
              <button className="button primary large" onClick={() => fileInputRef.current?.click()} disabled={busy}><FilePlus2 size={18} /> Importa il primo documento</button>
              <div className="supported-formats"><span>SUPPORTA</span><b>PDF</b><b>DOC</b><b>DOCX</b><b>DOCM</b><b>RTF</b><b>ODT</b></div>
              <div className="welcome-features">
                <div><HardDrive size={18} /><strong>Locale</strong><span>Archivio nel browser, senza cloud</span></div>
                <div><ScanText size={18} /><strong>Pagina originale</strong><span>Il PDF non viene ricreato</span></div>
                <div><Type size={18} /><strong>Campi precisi</strong><span>Testo, righe e celle tabellari</span></div>
              </div>
              {busy && <div className="import-progress"><div className="spinner" /> Preparazione del documento…</div>}
            </div>
          )}
        </main>

        {project && (
          <aside className="inspector-panel">
            <div className="inspector-header"><div><span className="panel-kicker">PANNELLO</span><h2>{selectedAnnotation ? 'Proprietà campo' : 'Documento'}</h2></div><Settings2 size={17} /></div>
            {selectedAnnotation ? (
              <div className="inspector-content">
                <div className="field-type-label"><span className={`type-dot ${selectedAnnotation.kind}`} />{selectedAnnotation.kind === 'field' ? 'CAMPO SU RIGA' : selectedAnnotation.kind === 'cell' ? 'CELLA TABELLA' : 'BLOCCO DI TESTO'}<span className="page-badge">Pag. {selectedAnnotation.page}</span></div>
                <label className="form-label">Contenuto</label>
                <textarea className="text-input text-area" rows={4} value={selectedAnnotation.text} onChange={event => updateAnnotation(selectedAnnotation.id, { text: event.target.value })} placeholder="Scrivi il testo da inserire…" autoFocus />
                <div className="form-row two">
                  <div><label className="form-label">Carattere</label><select className="text-input" value={selectedAnnotation.font} onChange={event => updateAnnotation(selectedAnnotation.id, { font: event.target.value as FontName })}><option value="Helvetica">Helvetica</option><option value="TimesRoman">Times New Roman</option><option value="Courier">Courier</option></select></div>
                  <div><label className="form-label">Dimensione (pt)</label><input className="text-input" type="number" min="5" max="72" step="0.5" value={selectedAnnotation.fontSize} onChange={event => updateAnnotation(selectedAnnotation.id, { fontSize: Math.max(5, Math.min(72, Number(event.target.value) || 5)) })} /></div>
                </div>
                <div className="form-row two color-row">
                  <div><label className="form-label">Colore testo</label><div className="color-input-wrap"><input type="color" value={selectedAnnotation.color} onChange={event => updateAnnotation(selectedAnnotation.id, { color: event.target.value })} /><span>{selectedAnnotation.color.toUpperCase()}</span></div></div>
                  <div><label className="form-label">Allineamento</label><div className="align-control"><button className={selectedAnnotation.align === 'left' ? 'active' : ''} onClick={() => updateAnnotation(selectedAnnotation.id, { align: 'left' })} title="Sinistra"><AlignLeft size={15} /></button><button className={selectedAnnotation.align === 'center' ? 'active' : ''} onClick={() => updateAnnotation(selectedAnnotation.id, { align: 'center' })} title="Centro"><AlignCenter size={15} /></button><button className={selectedAnnotation.align === 'right' ? 'active' : ''} onClick={() => updateAnnotation(selectedAnnotation.id, { align: 'right' })} title="Destra"><AlignRight size={15} /></button></div></div>
                </div>
                <div className="inspector-divider" />
                <div className="section-label">POSIZIONE E DIMENSIONI</div>
                <div className="form-row two"><div><label className="form-label">X (%)</label><input className="text-input" type="number" min="0" max="100" step="0.1" value={(selectedAnnotation.x * 100).toFixed(1)} onChange={event => updateAnnotation(selectedAnnotation.id, { x: Math.min(1 - selectedAnnotation.w, Math.max(0, Number(event.target.value) / 100 || 0)) })} /></div><div><label className="form-label">Y (%)</label><input className="text-input" type="number" min="0" max="100" step="0.1" value={(selectedAnnotation.y * 100).toFixed(1)} onChange={event => updateAnnotation(selectedAnnotation.id, { y: Math.min(1 - selectedAnnotation.h, Math.max(0, Number(event.target.value) / 100 || 0)) })} /></div></div>
                <div className="form-row two"><div><label className="form-label">Larghezza (%)</label><input className="text-input" type="number" min="1" max="100" step="0.1" value={(selectedAnnotation.w * 100).toFixed(1)} onChange={event => updateAnnotation(selectedAnnotation.id, { w: Math.max(0.01, Math.min(1 - selectedAnnotation.x, Number(event.target.value) / 100 || 0.01)) })} /></div><div><label className="form-label">Altezza (%)</label><input className="text-input" type="number" min="1" max="100" step="0.1" value={(selectedAnnotation.h * 100).toFixed(1)} onChange={event => updateAnnotation(selectedAnnotation.id, { h: Math.max(0.01, Math.min(1 - selectedAnnotation.y, Number(event.target.value) / 100 || 0.01)) })} /></div></div>
                <label className="checkbox-row"><input type="checkbox" checked={selectedAnnotation.underline} onChange={event => updateAnnotation(selectedAnnotation.id, { underline: event.target.checked })} /><span>Mostra linea inferiore</span></label>
                <div className="fit-note"><Check size={14} /> In esportazione il testo dei campi a riga viene ridotto automaticamente per rientrare nella larghezza impostata.</div>
                <button className="button danger-outline full-width" onClick={() => { updateProject(current => ({ ...current, annotations: current.annotations.filter(item => item.id !== selectedAnnotation.id) })); setSelectedId(null); }}><Trash2 size={15} /> Elimina campo</button>
              </div>
            ) : (
              <div className="inspector-content">
                <div className="analysis-card">
                  <div className="analysis-icon"><ScanText size={17} /></div>
                  <div><strong>Analisi del file</strong><span>{analysis ? 'Analisi completata' : 'Lettura in corso…'}</span></div>
                  {analysis && <Check size={15} className="analysis-check" />}
                </div>
                {analysis ? (
                  <div className="analysis-grid">
                    <div><strong>{analysis.pages}</strong><span>Pagine</span></div>
                    <div><strong>{analysis.textCharacters.toLocaleString('it-IT')}</strong><span>Caratteri rilevati</span></div>
                    <div><strong>{analysis.formFields}</strong><span>Campi modulo</span></div>
                    <div><strong>{project.annotations.length}</strong><span>Modifiche</span></div>
                  </div>
                ) : <div className="analysis-loading">Il documento viene letto pagina per pagina. Per i PDF scansionati, il testo potrebbe non essere rilevabile senza OCR.</div>}
                <div className="inspector-divider" />
                <div className="section-label">INFORMAZIONI FILE</div>
                <div className="file-info-row"><span>Nome</span><strong title={project.sourceName}>{project.sourceName}</strong></div>
                <div className="file-info-row"><span>Formato</span><strong>{project.sourceType === 'pdf' ? 'PDF' : 'Word convertito in PDF'}</strong></div>
                <div className="file-info-row"><span>Dimensione</span><strong>{formatBytes(project.originalBytes.byteLength)}</strong></div>
                {analysis?.metadataTitle && <div className="file-info-row"><span>Titolo PDF</span><strong>{analysis.metadataTitle}</strong></div>}
                {analysis?.producer && <div className="file-info-row"><span>Produttore</span><strong>{analysis.producer}</strong></div>}
                <div className="inspector-divider" />
                <div className="section-label">MODALITÀ DI LAVORO</div>
                <div className="integrity-note"><ShieldCheck size={16} /><p><strong>Originale conservato</strong><br />I campi aggiunti vengono applicati a una copia durante l’esportazione. Il file di partenza rimane disponibile senza alterazioni.</p></div>
                <div className="integrity-note"><Info size={16} /><p><strong>Posizionamento</strong><br />Per allineare il testo a una riga, usa “Riga / campo”, clicca sulla linea e regola X, Y, larghezza e dimensione nel pannello.</p></div>
              </div>
            )}
            <div className="inspector-bottom"><span className="privacy-chip mini"><ShieldCheck size={12} /> Elaborazione locale</span></div>
          </aside>
        )}
      </div>

      {notice && <div className={`toast ${notice.tone}`}><span>{notice.tone === 'success' ? <Check size={16} /> : notice.tone === 'error' ? <X size={16} /> : <Info size={16} />}</span>{notice.text}<button onClick={() => setNotice(null)}><X size={14} /></button></div>}

      {helpOpen && <div className="modal-backdrop" onClick={() => setHelpOpen(false)}><div className="help-modal" onClick={event => event.stopPropagation()}>
        <div className="modal-header"><div><span className="panel-kicker">GUIDA RAPIDA</span><h2>Come usare CartaStudio</h2></div><button className="icon-button" onClick={() => setHelpOpen(false)}><X size={17} /></button></div>
        <div className="help-step"><span>01</span><div><strong>Importa un documento</strong><p>PDF si apre direttamente. DOC e DOCX vengono convertiti in PDF sul computer tramite LibreOffice, se installato.</p></div></div>
        <div className="help-step"><span>02</span><div><strong>Scegli uno strumento</strong><p>“Testo” aggiunge un blocco; “Riga / campo” inserisce un valore su una linea; “Cella tabella” permette di compilare una singola cella.</p></div></div>
        <div className="help-step"><span>03</span><div><strong>Regola il testo</strong><p>Seleziona il campo per modificare contenuto, carattere, dimensione, allineamento e coordinate. I campi a riga adattano la dimensione alla larghezza.</p></div></div>
        <div className="help-step"><span>04</span><div><strong>Esporta una copia</strong><p>“Esporta PDF” crea un nuovo PDF con le modifiche sovrapposte. “Originale” scarica il file di partenza intatto.</p></div></div>
        <div className="help-warning"><Info size={16} /><p><strong>Limiti importanti.</strong> L’app compila PDF tramite livelli di testo sovrapposti: non riscrive il testo originario né ricostruisce semanticamente le tabelle. I documenti Word sono convertiti in PDF e l’esportazione modificata è PDF, non DOCX. La resa delle conversioni può variare in base a font, macro, campi e funzioni proprietarie di Microsoft Office. I campi modulo standard AcroForm si possono compilare; XFA e firme digitali non sono gestiti. Per PDF scansionati serve un modulo OCR dedicato.</p></div>
        <button className="button primary full-width" onClick={() => setHelpOpen(false)}>Ho capito</button>
      </div></div>}

      {busy && project && <div className="busy-overlay"><div className="spinner" /><span>Operazione in corso…</span></div>}
    </div>
  );
}

export default App;
