import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Maximize2,
  ScanSearch,
  Layers,
  Loader2,
  AlertCircle,
  CheckCircle2,
  SlidersHorizontal,
} from 'lucide-react';
import { renderPdfPageToCanvas, type PdfDocumentProxy } from '../utils/pdfRenderer';
import type { HighlighterColorHint, PageState } from '../types/survey';

interface PdfPlanViewerProps {
  pdfDoc: PdfDocumentProxy;
  fileName: string;
  totalPages: number;
  currentPage: number;
  pageStates: Record<number, PageState>;
  highlighterColor: HighlighterColorHint;
  isBatchAnalyzing: boolean;
  batchProgress: { current: number; total: number } | null;
  onPageChange: (page: number) => void;
  onRotatePage: (page: number) => void;
  onHighlighterColorChange: (color: HighlighterColorHint) => void;
  onAnalyzePage: (page: number) => void;
  onAnalyzeAll: () => void;
  onOpenRangeModal: () => void;
  onCancelBatch: () => void;
}

const COLOR_OPTIONS: { value: HighlighterColorHint; label: string }[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'amarillo', label: 'Amarillo' },
  { value: 'verde', label: 'Verde' },
  { value: 'rosa', label: 'Rosa' },
  { value: 'naranja', label: 'Naranja' },
  { value: 'azul', label: 'Azul' },
];

export const PdfPlanViewer: React.FC<PdfPlanViewerProps> = ({
  pdfDoc,
  fileName,
  totalPages,
  currentPage,
  pageStates,
  highlighterColor,
  isBatchAnalyzing,
  batchProgress,
  onPageChange,
  onRotatePage,
  onHighlighterColorChange,
  onAnalyzePage,
  onAnalyzeAll,
  onOpenRangeModal,
  onCancelBatch,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [zoom, setZoom] = useState<number>(1);
  const [fitScale, setFitScale] = useState<number>(1);
  const [isRendering, setIsRendering] = useState<boolean>(false);
  const [renderError, setRenderError] = useState<string | null>(null);

  // Drag-to-pan state for desktop/touch when zoomed
  const dragStateRef = useRef<{
    isDown: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  }>({ isDown: false, startX: 0, startY: 0, scrollLeft: 0, scrollTop: 0 });

  // Pinch-to-zoom state
  const pinchStartDistRef = useRef<number | null>(null);
  const pinchStartZoomRef = useRef<number>(1);

  const currentPageState = pageStates[currentPage] ?? {
    pageNumber: currentPage,
    status: 'idle',
    rotation: 0,
  };

  // Compute responsive fit scale whenever page, rotation, or container width changes
  useEffect(() => {
    let cancelled = false;

    async function computeFitScale() {
      if (!containerRef.current) return;
      try {
        const page = await pdfDoc.getPage(currentPage);
        if (cancelled || !containerRef.current) return;
        const totalRotation = (page.rotate + currentPageState.rotation) % 360;
        const baseViewport = page.getViewport({ scale: 1, rotation: totalRotation });
        const availableWidth = Math.max(containerRef.current.clientWidth - 24, 260);
        const computed = Math.min(Math.max(availableWidth / baseViewport.width, 0.35), 2.0);
        setFitScale(computed);
      } catch {
        // Ignore transient fit measurement error
      }
    }

    computeFitScale();
    const observer = new ResizeObserver(() => {
      computeFitScale();
    });
    if (containerRef.current) {
      observer.observe(containerRef.current);
    }

    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [pdfDoc, currentPage, currentPageState.rotation]);

  // Render PDF page onto visible canvas
  useEffect(() => {
    let cancelled = false;
    let cancelTask: (() => void) | undefined;

    async function render() {
      if (!canvasRef.current) return;
      setIsRendering(true);
      setRenderError(null);
      try {
        const effectiveScale = fitScale * zoom;
        const result = await renderPdfPageToCanvas(
          pdfDoc,
          currentPage,
          canvasRef.current,
          effectiveScale,
          currentPageState.rotation
        );
        cancelTask = result.cancel;
      } catch (err) {
        if (!cancelled) {
          const msg = err instanceof Error ? err.message : '';
          if (!msg.toLowerCase().includes('cancel')) {
            setRenderError('No se pudo renderizar esta página del PDF.');
          }
        }
      } finally {
        if (!cancelled) {
          setIsRendering(false);
        }
      }
    }

    render();

    return () => {
      cancelled = true;
      cancelTask?.();
    };
  }, [pdfDoc, currentPage, fitScale, zoom, currentPageState.rotation]);

  const handleZoomIn = () => setZoom((z) => Math.min(Number((z + 0.35).toFixed(2)), 4));
  const handleZoomOut = () => setZoom((z) => Math.max(Number((z - 0.35).toFixed(2)), 0.6));
  const handleZoomReset = () => {
    setZoom(1);
    if (containerRef.current) {
      containerRef.current.scrollTo({ top: 0, left: 0, behavior: 'smooth' });
    }
  };

  // Mouse drag-to-pan
  const onMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!containerRef.current || zoom <= 1) return;
    dragStateRef.current = {
      isDown: true,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: containerRef.current.scrollLeft,
      scrollTop: containerRef.current.scrollTop,
    };
  };

  const onMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.isDown || !containerRef.current) return;
    e.preventDefault();
    const dx = e.clientX - dragStateRef.current.startX;
    const dy = e.clientY - dragStateRef.current.startY;
    containerRef.current.scrollLeft = dragStateRef.current.scrollLeft - dx;
    containerRef.current.scrollTop = dragStateRef.current.scrollTop - dy;
  };

  const stopMouseDrag = () => {
    dragStateRef.current.isDown = false;
  };

  // Two-finger pinch zoom on touch devices
  const onTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDistRef.current = Math.hypot(dx, dy);
      pinchStartZoomRef.current = zoom;
    }
  };

  const onTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchStartDistRef.current !== null) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const ratio = dist / pinchStartDistRef.current;
      const nextZoom = Math.min(Math.max(Number((pinchStartZoomRef.current * ratio).toFixed(2)), 0.6), 4);
      setZoom(nextZoom);
    }
  };

  const onTouchEnd = () => {
    pinchStartDistRef.current = null;
  };

  const analyzedCount = Object.values(pageStates).filter((p) => p.status === 'done').length;

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm flex flex-col overflow-hidden">
      {/* Top Toolbar: File meta & Page Navigation */}
      <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900 truncate max-w-[220px] sm:max-w-xs">
            {fileName}
          </p>
          <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums mt-0.5">
            <span>
              Página {currentPage} de {totalPages}
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {analyzedCount}/{totalPages} analizadas
            </span>
          </div>
        </div>

        {/* Page Nav Controls (>=44px touch targets) */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onPageChange(Math.max(1, currentPage - 1))}
            disabled={currentPage <= 1}
            aria-label="Página anterior"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <select
            aria-label="Seleccionar página"
            value={currentPage}
            onChange={(e) => onPageChange(Number(e.target.value))}
            className="min-h-[44px] px-2.5 rounded-xl border border-slate-200 bg-white text-xs sm:text-sm font-medium text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-sky-600"
          >
            {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((num) => (
              <option key={num} value={num}>
                Pág. {num}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
            disabled={currentPage >= totalPages}
            aria-label="Página siguiente"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-40 disabled:pointer-events-none transition-colors"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Zoom, Rotation & Highlighter Controls */}
      <div className="px-4 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleZoomOut}
            aria-label="Reducir zoom"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 transition-colors"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={handleZoomReset}
            title="Restablecer zoom al ancho"
            className="min-h-[44px] px-2.5 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white text-xs font-mono font-medium text-slate-800 tabular-nums hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            <Maximize2 className="w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <span>{Math.round(zoom * 100)}%</span>
          </button>
          <button
            type="button"
            onClick={handleZoomIn}
            aria-label="Ampliar zoom"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 transition-colors"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onRotatePage(currentPage)}
            title="Rotar plano 90°"
            aria-label="Rotar página 90 grados"
            className="min-h-[44px] px-3 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCw className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline">Rotar</span>
          </button>
        </div>

        {/* Fluorescent Color Hint */}
        <div className="flex items-center gap-2">
          <label htmlFor="color-hint" className="text-xs font-medium text-slate-600 whitespace-nowrap">
            Rotulador:
          </label>
          <select
            id="color-hint"
            value={highlighterColor}
            onChange={(e) => onHighlighterColorChange(e.target.value as HighlighterColorHint)}
            className="min-h-[44px] px-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-600"
          >
            {COLOR_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Scrollable / Pan-Ready Canvas Stage */}
      <div
        ref={containerRef}
        onMouseDown={onMouseDown}
        onMouseMove={onMouseMove}
        onMouseUp={stopMouseDrag}
        onMouseLeave={stopMouseDrag}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        className={`relative bg-slate-200/70 overflow-auto p-3 min-h-[340px] h-[52vh] lg:h-[62vh] flex items-start justify-center select-none ${
          zoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''
        }`}
      >
        {isRendering && (
          <div className="absolute top-3 right-3 z-10 inline-flex items-center gap-1.5 rounded-lg bg-slate-900/85 text-white px-2.5 py-1.5 text-xs">
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            <span>Renderizando...</span>
          </div>
        )}

        {renderError ? (
          <div className="m-auto max-w-sm rounded-xl bg-white border border-red-200 p-4 text-center text-sm text-red-800">
            {renderError}
          </div>
        ) : (
          <div className="inline-block bg-white shadow-md border border-slate-300">
            <canvas ref={canvasRef} className="block" />
          </div>
        )}
      </div>

      {/* Page Status & Vision Trigger Bar */}
      <div className="px-4 py-3 border-t border-slate-200 bg-white space-y-3">
        {/* Per-page analysis feedback */}
        {currentPageState.status === 'done' && currentPageState.summary && (
          <div className="flex items-start gap-2 text-xs text-slate-600">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{currentPageState.summary}</span>
          </div>
        )}
        {currentPageState.status === 'error' && currentPageState.error && (
          <div className="flex items-start gap-2 text-xs text-red-700" role="alert">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{currentPageState.error}</span>
          </div>
        )}

        {/* Extraction Action Buttons */}
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <button
            type="button"
            onClick={() => onAnalyzePage(currentPage)}
            disabled={isBatchAnalyzing || currentPageState.status === 'analyzing'}
            className="flex-1 min-h-[44px] px-3.5 py-2.5 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            {currentPageState.status === 'analyzing' && !isBatchAnalyzing ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Analizando pág. {currentPage}...</span>
              </>
            ) : (
              <>
                <ScanSearch className="w-4 h-4" aria-hidden="true" />
                <span>
                  {currentPageState.status === 'done'
                    ? `Reanalizar pág. ${currentPage}`
                    : `Analizar pág. ${currentPage}`}
                </span>
              </>
            )}
          </button>

          {totalPages > 1 && (
            isBatchAnalyzing ? (
              <button
                type="button"
                onClick={onCancelBatch}
                className="min-h-[44px] px-3.5 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0"
              >
                <Loader2 className="w-4 h-4 animate-spin text-sky-700" aria-hidden="true" />
                <span>
                  Detener ({batchProgress?.current ?? 1}/{batchProgress?.total ?? totalPages})
                </span>
              </button>
            ) : (
              <div className="grid grid-cols-2 gap-2 shrink-0">
                <button
                  type="button"
                  onClick={onOpenRangeModal}
                  disabled={currentPageState.status === 'analyzing'}
                  className="min-h-[44px] px-3 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <SlidersHorizontal className="w-4 h-4 text-sky-700" aria-hidden="true" />
                  <span>Por rango</span>
                </button>
                <button
                  type="button"
                  onClick={onAnalyzeAll}
                  disabled={currentPageState.status === 'analyzing'}
                  className="min-h-[44px] px-3 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-900 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <Layers className="w-4 h-4 text-slate-700" aria-hidden="true" />
                  <span>Todas ({totalPages})</span>
                </button>
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
};
