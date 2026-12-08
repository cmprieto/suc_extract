import React, { useState } from 'react';
import { X, Layers, Loader2 } from 'lucide-react';

interface RangeModalProps {
  totalPages: number;
  currentPage: number;
  isAnalyzing: boolean;
  onClose: () => void;
  onStartRange: (start: number, end: number) => void;
}

export const RangeModal: React.FC<RangeModalProps> = ({
  totalPages,
  currentPage,
  isAnalyzing,
  onClose,
  onStartRange,
}) => {
  const [startPage, setStartPage] = useState<number>(1);
  const [endPage, setEndPage] = useState<number>(totalPages);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const s = Number(startPage);
    const end = Number(endPage);

    if (!Number.isInteger(s) || !Number.isInteger(end) || s < 1 || end > totalPages || s > end) {
      setErrorMsg(`Indica un rango válido entre 1 y ${totalPages} (inicio <= fin).`);
      return;
    }

    setErrorMsg(null);
    onStartRange(s, end);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="range-modal-title"
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4"
    >
      <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-sky-50 text-sky-700 flex items-center justify-center">
              <Layers className="w-5 h-5" />
            </div>
            <h3 id="range-modal-title" className="font-display text-lg font-bold text-slate-900">
              Analizar rango de páginas
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar modal"
            className="min-h-[40px] min-w-[40px] rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
          Selecciona el número de página inicial y final para procesar secuencialmente con visión por IA
          los planos SUC de ese rango.
        </p>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="start-page-input" className="block text-xs font-semibold text-slate-700 mb-1">
                Página inicial:
              </label>
              <input
                id="start-page-input"
                type="number"
                min={1}
                max={totalPages}
                value={startPage}
                onChange={(e) => setStartPage(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600 tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="end-page-input" className="block text-xs font-semibold text-slate-700 mb-1">
                Página final:
              </label>
              <input
                id="end-page-input"
                type="number"
                min={1}
                max={totalPages}
                value={endPage}
                onChange={(e) => setEndPage(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600 tabular-nums"
              />
            </div>
          </div>

          {errorMsg && (
            <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              {errorMsg}
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-4 rounded-xl border border-slate-300 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isAnalyzing}
              className="min-h-[44px] px-5 rounded-xl bg-sky-700 text-white text-sm font-semibold hover:bg-sky-800 inline-flex items-center gap-2 disabled:opacity-50 transition-colors"
            >
              {isAnalyzing && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              <span>Iniciar análisis por rango</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
