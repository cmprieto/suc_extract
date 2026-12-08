import React, { useCallback, useRef, useState } from 'react';
import {
  FileText,
  Map as MapIcon,
  ScanSearch,
  Copy,
  Check,
  Download,
  Loader2,
} from 'lucide-react';
import { PdfUploadHero } from './components/PdfUploadHero';
import { PdfPlanViewer } from './components/PdfPlanViewer';
import { RouteEditor } from './components/RouteEditor';
import { RangeModal } from './components/RangeModal';
import {
  loadPdfFromFile,
  renderPdfPageForVision,
  type PdfDocumentProxy,
} from './utils/pdfRenderer';
import {
  buildTxtFilename,
  mergeExtractedSections,
  sectionsToTxt,
} from './utils/routeFormatter';
import type {
  AnalyzePageResponse,
  HighlighterColorHint,
  PageState,
  RouteSection,
} from './types/survey';

export default function App() {
  const hiddenFileInputRef = useRef<HTMLInputElement>(null);
  const batchCancelRef = useRef<boolean>(false);

  const [pdfDoc, setPdfDoc] = useState<PdfDocumentProxy | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [totalPages, setTotalPages] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageStates, setPageStates] = useState<Record<number, PageState>>({});
  const [highlighterColor, setHighlighterColor] = useState<HighlighterColorHint>('auto');

  const [isLoadingPdf, setIsLoadingPdf] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const [isBatchAnalyzing, setIsBatchAnalyzing] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(
    null
  );
  const [showRangeModal, setShowRangeModal] = useState<boolean>(false);

  const [sections, setSections] = useState<RouteSection[]>([]);
  const [rawTxt, setRawTxt] = useState<string>('');
  const [mobileTab, setMobileTab] = useState<'viewer' | 'editor'>('viewer');
  const [copied, setCopied] = useState<boolean>(false);

  const resetWorkspace = useCallback(() => {
    batchCancelRef.current = true;
    setIsBatchAnalyzing(false);
    setBatchProgress(null);
    setShowRangeModal(false);
    if (pdfDoc) {
      pdfDoc.cleanup().catch(() => {});
    }
    setPdfDoc(null);
    setFileName(null);
    setTotalPages(0);
    setCurrentPage(1);
    setPageStates({});
    setSections([]);
    setRawTxt('');
    setLoadError(null);
    setGlobalError(null);
    setMobileTab('viewer');
    setCopied(false);
  }, [pdfDoc]);

  const handleSelectPdfFile = useCallback(
    async (file: File) => {
      if (file.type && file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
        setLoadError('Por favor, selecciona un archivo PDF válido (.pdf).');
        return;
      }

      setIsLoadingPdf(true);
      setLoadError(null);
      setGlobalError(null);

      try {
        if (pdfDoc) {
          await pdfDoc.cleanup().catch(() => {});
        }
        const loaded = await loadPdfFromFile(file);
        const initialStates: Record<number, PageState> = {};
        for (let i = 1; i <= loaded.numPages; i += 1) {
          initialStates[i] = {
            pageNumber: i,
            status: 'idle',
            rotation: 0,
          };
        }
        setPdfDoc(loaded);
        setFileName(file.name);
        setTotalPages(loaded.numPages);
        setCurrentPage(1);
        setPageStates(initialStates);
        setSections([]);
        setRawTxt('');
        setMobileTab('viewer');
      } catch {
        setLoadError(
          'No se pudo abrir el PDF. Comprueba que el archivo no esté dañado ni protegido con contraseña.'
        );
      } finally {
        setIsLoadingPdf(false);
      }
    },
    [pdfDoc]
  );

  const handleRotatePage = useCallback((pageNum: number) => {
    setPageStates((prev) => {
      const curr = prev[pageNum] ?? { pageNumber: pageNum, status: 'idle', rotation: 0 };
      const nextRotation = ((curr.rotation + 90) % 360) as 0 | 90 | 180 | 270;
      return {
        ...prev,
        [pageNum]: {
          ...curr,
          rotation: nextRotation,
        },
      };
    });
  }, []);

  const analyzeSinglePageInternal = useCallback(
    async (
      doc: PdfDocumentProxy,
      pageNum: number,
      total: number,
      rotation: 0 | 90 | 180 | 270,
      previousContext: string,
      currentSectionsSnapshot: RouteSection[],
      replacePageMode: boolean
    ): Promise<{ nextSections: RouteSection[]; summary: string }> => {
      setPageStates((prev) => ({
        ...prev,
        [pageNum]: {
          ...(prev[pageNum] ?? { pageNumber: pageNum, rotation }),
          status: 'analyzing',
          error: undefined,
        },
      }));

      const { base64, mimeType } = await renderPdfPageForVision(doc, pageNum, rotation);

      const res = await fetch('/api/analyze-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: base64,
          mimeType,
          pageNumber: pageNum,
          totalPages: total,
          previousSectionContext: previousContext,
          highlighterColorHint: highlighterColor,
        }),
      });

      const payload = (await res.json()) as AnalyzePageResponse & { error?: string };

      if (!res.ok) {
        throw new Error(payload.error || 'Error al analizar la página del plano.');
      }

      const nextSections = mergeExtractedSections(
        currentSectionsSnapshot,
        pageNum,
        payload.sections || [],
        replacePageMode
      );

      setPageStates((prev) => ({
        ...prev,
        [pageNum]: {
          ...(prev[pageNum] ?? { pageNumber: pageNum, rotation }),
          status: 'done',
          summary: payload.pageSummary,
          error: undefined,
        },
      }));

      return {
        nextSections,
        summary: payload.pageSummary,
      };
    },
    [highlighterColor]
  );

  const handleAnalyzeSinglePage = useCallback(
    async (pageNum: number) => {
      if (!pdfDoc) return;
      setGlobalError(null);

      const rotation = pageStates[pageNum]?.rotation ?? 0;
      const priorSections = sections.filter(
        (sec) => (sec.pageNumber ?? 0) < pageNum || sec.items.some((i) => (i.pageNumber ?? 0) < pageNum)
      );
      const lastPrior = priorSections[priorSections.length - 1];
      const previousContext = lastPrior ? lastPrior.label : '';

      try {
        const { nextSections } = await analyzeSinglePageInternal(
          pdfDoc,
          pageNum,
          totalPages,
          rotation,
          previousContext,
          sections,
          true
        );
        setSections(nextSections);
        setRawTxt(sectionsToTxt(nextSections));
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : 'No se pudo analizar la página seleccionada.';
        setPageStates((prev) => ({
          ...prev,
          [pageNum]: {
            ...(prev[pageNum] ?? { pageNumber: pageNum, rotation }),
            status: 'error',
            error: msg,
          },
        }));
        setGlobalError(msg);
      }
    },
    [analyzeSinglePageInternal, pageStates, pdfDoc, sections, totalPages]
  );

  const handleAnalyzeAllPages = useCallback(async () => {
    if (!pdfDoc) return;
    batchCancelRef.current = false;
    setGlobalError(null);
    setIsBatchAnalyzing(true);
    setBatchProgress({ current: 1, total: totalPages });

    let accumulatedSections: RouteSection[] = [];
    setSections([]);
    setRawTxt('');

    try {
      for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
        if (batchCancelRef.current) {
          break;
        }
        setBatchProgress({ current: pageNum, total: totalPages });
        setCurrentPage(pageNum);

        const rotation = pageStates[pageNum]?.rotation ?? 0;
        const lastSec = accumulatedSections[accumulatedSections.length - 1];
        const previousContext = lastSec ? lastSec.label : '';

        try {
          const { nextSections } = await analyzeSinglePageInternal(
            pdfDoc,
            pageNum,
            totalPages,
            rotation,
            previousContext,
            accumulatedSections,
            false
          );
          accumulatedSections = nextSections;
          setSections(accumulatedSections);
          setRawTxt(sectionsToTxt(accumulatedSections));
        } catch (err) {
          const msg =
            err instanceof Error ? err.message : `Error al analizar la página ${pageNum}.`;
          setPageStates((prev) => ({
            ...prev,
            [pageNum]: {
              ...(prev[pageNum] ?? { pageNumber: pageNum, rotation }),
              status: 'error',
              error: msg,
            },
          }));
          setGlobalError(msg);
          break;
        }
      }
    } finally {
      setIsBatchAnalyzing(false);
      setBatchProgress(null);
    }
  }, [analyzeSinglePageInternal, pageStates, pdfDoc, totalPages]);

  const handleAnalyzeRange = useCallback(
    async (startPage: number, endPage: number) => {
      if (!pdfDoc) return;
      batchCancelRef.current = false;
      setGlobalError(null);
      setShowRangeModal(false);
      setIsBatchAnalyzing(true);
      setBatchProgress({ current: startPage, total: endPage });

      // Keep sections outside the range and rebuild/replace inside the range
      let accumulatedSections = sections.filter(
        (sec) => (sec.pageNumber ?? 0) < startPage || (sec.pageNumber ?? 0) > endPage
      );

      try {
        for (let pageNum = startPage; pageNum <= endPage; pageNum += 1) {
          if (batchCancelRef.current) {
            break;
          }
          setBatchProgress({ current: pageNum, total: endPage });
          setCurrentPage(pageNum);

          const rotation = pageStates[pageNum]?.rotation ?? 0;
          const lastSec = accumulatedSections[accumulatedSections.length - 1];
          const previousContext = lastSec ? lastSec.label : '';

          try {
            // For range analysis, replace page mode for each page in the range
            const { nextSections } = await analyzeSinglePageInternal(
              pdfDoc,
              pageNum,
              totalPages,
              rotation,
              previousContext,
              accumulatedSections,
              true
            );
            accumulatedSections = nextSections;
            setSections(accumulatedSections);
            setRawTxt(sectionsToTxt(accumulatedSections));
          } catch (err) {
            const msg =
              err instanceof Error ? err.message : `Error al analizar la página ${pageNum}.`;
            setPageStates((prev) => ({
              ...prev,
              [pageNum]: {
                ...(prev[pageNum] ?? { pageNumber: pageNum, rotation }),
                status: 'error',
                error: msg,
              },
            }));
            setGlobalError(msg);
            break;
          }
        }
      } finally {
        setIsBatchAnalyzing(false);
        setBatchProgress(null);
      }
    },
    [analyzeSinglePageInternal, pageStates, pdfDoc, sections, totalPages]
  );

  const handleCancelBatch = useCallback(() => {
    batchCancelRef.current = true;
  }, []);

  const handleUpdateSections = useCallback((nextSections: RouteSection[]) => {
    setSections(nextSections);
    setRawTxt(sectionsToTxt(nextSections));
  }, []);

  const handleUpdateRawTxt = useCallback((nextTxt: string) => {
    setRawTxt(nextTxt);
  }, []);

  const handleJumpToPage = useCallback(
    (pageNum: number) => {
      const clamped = Math.min(Math.max(1, pageNum), totalPages || 1);
      setCurrentPage(clamped);
      setMobileTab('viewer');
    },
    [totalPages]
  );

  const handleCopyTxt = useCallback(async () => {
    const content = rawTxt.trim();
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setGlobalError('No se pudo copiar al portapapeles en este navegador.');
    }
  }, [rawTxt]);

  const handleDownloadTxt = useCallback(() => {
    const content = rawTxt.trim();
    if (!content) return;
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = buildTxtFilename(fileName);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }, [fileName, rawTxt]);

  const currentPageAnalyzing = pageStates[currentPage]?.status === 'analyzing';

  return (
    <div className="min-h-screen flex flex-col blueprint-grid text-slate-900">
      {/* Hidden input for Top Bar "Nuevo PDF" action */}
      <input
        ref={hiddenFileInputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            handleSelectPdfFile(f);
            e.target.value = '';
          }
        }}
      />

      {/* Top Bar Contract: 3 zones (Wordmark — Nav links — 1 Primary Action) */}
      <header className="sticky top-0 z-30 h-[52px] bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-8">
        <a
          href="#inicio"
          onClick={(e) => {
            e.preventDefault();
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          className="font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          Replanteo FTTH
        </a>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          <a
            href="#inicio"
            onClick={(e) => {
              e.preventDefault();
              if (pdfDoc) resetWorkspace();
            }}
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Subir plano
          </a>
          <a
            href="#visor"
            onClick={(e) => {
              e.preventDefault();
              setMobileTab('viewer');
              document.getElementById('visor')?.scrollIntoView({ behavior: 'smooth' });
            }}
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Visor PDF
          </a>
          <a
            href="#editor"
            onClick={(e) => {
              e.preventDefault();
              setMobileTab('editor');
              document.getElementById('editor')?.scrollIntoView({ behavior: 'smooth' });
            }}
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Editor TXT
          </a>
          <a
            href="#formato"
            onClick={(e) => {
              e.preventDefault();
              document.getElementById('formato')?.scrollIntoView({ behavior: 'smooth' });
            }}
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Formato SUC
          </a>
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => {
              if (pdfDoc) {
                resetWorkspace();
              } else {
                hiddenFileInputRef.current?.click();
              }
            }}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-medium transition-colors whitespace-nowrap shrink-0"
          >
            {pdfDoc ? 'Limpiar / Nuevo PDF' : 'Subir PDF'}
          </button>
        </div>
      </header>

      <main id="inicio" className={`flex-1 ${pdfDoc ? 'pb-20 lg:pb-8' : 'pb-10'}`}>
        {!pdfDoc ? (
          <PdfUploadHero
            onSelectFile={handleSelectPdfFile}
            isLoading={isLoadingPdf}
            errorMessage={loadError}
          />
        ) : (
          <div className="max-w-[1440px] mx-auto px-3 sm:px-6 pt-4 sm:pt-6">
            {/* Mobile Workspace Switcher (Inline, non-sticky to respect 15% mobile sticky cap) */}
            <div className="lg:hidden mb-3 grid grid-cols-2 gap-1 p-1 bg-slate-200/80 rounded-xl">
              <button
                type="button"
                onClick={() => setMobileTab('viewer')}
                className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                  mobileTab === 'viewer'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                <MapIcon className="w-4 h-4" aria-hidden="true" />
                <span>Plano PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setMobileTab('editor')}
                className={`min-h-[44px] px-3 py-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                  mobileTab === 'editor'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600'
                }`}
              >
                <FileText className="w-4 h-4" aria-hidden="true" />
                <span>Recorrido .TXT ({sections.length})</span>
              </button>
            </div>

            {globalError && (
              <div
                role="alert"
                className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs sm:text-sm text-red-800 flex items-center justify-between gap-3"
              >
                <span>{globalError}</span>
                <button
                  type="button"
                  onClick={() => setGlobalError(null)}
                  className="text-xs font-semibold underline shrink-0"
                >
                  Cerrar
                </button>
              </div>
            )}

            {/* Desktop 2-Column Workbench / Mobile Tabbed Panes */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div
                id="visor"
                className={`lg:col-span-7 ${mobileTab === 'viewer' ? 'block' : 'hidden lg:block'}`}
              >
                <PdfPlanViewer
                  pdfDoc={pdfDoc}
                  fileName={fileName ?? 'plano_suc.pdf'}
                  totalPages={totalPages}
                  currentPage={currentPage}
                  pageStates={pageStates}
                  highlighterColor={highlighterColor}
                  isBatchAnalyzing={isBatchAnalyzing}
                  batchProgress={batchProgress}
                  onPageChange={setCurrentPage}
                  onRotatePage={handleRotatePage}
                  onHighlighterColorChange={setHighlighterColor}
                  onAnalyzePage={handleAnalyzeSinglePage}
                  onAnalyzeAll={handleAnalyzeAllPages}
                  onOpenRangeModal={() => setShowRangeModal(true)}
                  onCancelBatch={handleCancelBatch}
                />
              </div>

              <div
                id="editor"
                className={`lg:col-span-5 ${mobileTab === 'editor' ? 'block' : 'hidden lg:block'}`}
              >
                <RouteEditor
                  sections={sections}
                  rawTxt={rawTxt}
                  pdfFileName={fileName}
                  isAnalyzing={isBatchAnalyzing || currentPageAnalyzing}
                  onUpdateSections={handleUpdateSections}
                  onUpdateRawTxt={handleUpdateRawTxt}
                  onJumpToPage={handleJumpToPage}
                  onCopyTxt={handleCopyTxt}
                  onDownloadTxt={handleDownloadTxt}
                  onResetWorkspace={resetWorkspace}
                  copied={copied}
                />
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Range Selection Modal */}
      {showRangeModal && (
        <RangeModal
          totalPages={totalPages}
          currentPage={currentPage}
          isAnalyzing={isBatchAnalyzing}
          onClose={() => setShowRangeModal(false)}
          onStartRange={handleAnalyzeRange}
        />
      )}

      {/* Mobile Thumb-Zone Bottom Action Bar (<= 56px, paired with 52px header stays < 15% height) */}
      {pdfDoc && (
        <div className="lg:hidden fixed bottom-0 left-0 right-0 z-30 h-14 bg-white/95 backdrop-blur-md border-t border-slate-200 px-3 flex items-center gap-2 pb-safe">
          {mobileTab === 'viewer' ? (
            <>
              <button
                type="button"
                onClick={() => handleAnalyzeSinglePage(currentPage)}
                disabled={isBatchAnalyzing || currentPageAnalyzing}
                className="flex-1 min-h-[44px] px-3 rounded-xl bg-sky-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 whitespace-nowrap"
              >
                {currentPageAnalyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>Analizando pág. {currentPage}...</span>
                  </>
                ) : (
                  <>
                    <ScanSearch className="w-4 h-4" aria-hidden="true" />
                    <span>Analizar pág. {currentPage}</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setMobileTab('editor')}
                className="min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <FileText className="w-4 h-4" aria-hidden="true" />
                <span>Ver TXT ({sections.length})</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={handleCopyTxt}
                disabled={!rawTxt.trim()}
                className="flex-1 min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-slate-900 text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
              >
                {copied ? (
                  <>
                    <Check className="w-4 h-4 text-emerald-700" aria-hidden="true" />
                    <span>Copiado</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-4 h-4" aria-hidden="true" />
                    <span>Copiar</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={handleDownloadTxt}
                disabled={!rawTxt.trim()}
                className="flex-1 min-h-[44px] px-3 rounded-xl bg-slate-900 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 whitespace-nowrap"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>Descargar .TXT</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
