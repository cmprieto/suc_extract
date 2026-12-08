import React, { useRef, useState } from 'react';
import { FileUp, FileText, Highlighter, ArrowRight } from 'lucide-react';

interface PdfUploadHeroProps {
  onSelectFile: (file: File) => void;
  isLoading: boolean;
  errorMessage: string | null;
}

const EXAMPLE_TXT = `Tramo 1:
CR9 (ID 11227415)
CR6 (ID 11227356)
Tramo 1.1
CR5
CR6
L1787015 N108 (ID11357340)`;

export const PdfUploadHero: React.FC<PdfUploadHeroProps> = ({
  onSelectFile,
  isLoading,
  errorMessage,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      onSelectFile(file);
      e.target.value = '';
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      onSelectFile(file);
    }
  };

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 py-6 sm:py-10">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
        {/* Main Focal Anchor: PDF Upload Dropzone */}
        <div className="lg:col-span-7 flex flex-col justify-between bg-white border border-slate-200 rounded-2xl p-5 sm:p-8 shadow-sm">
          <div>
            <p className="text-xs font-medium text-sky-700 tracking-wide mb-2">
              Herramienta de campo · Replanteo FTTH
            </p>
            <h1 className="font-display text-2xl sm:text-4xl font-bold text-slate-900 tracking-tight text-balance">
              Convierte planos SUC subrayados en un recorrido .TXT listo para campo
            </h1>
            <p className="mt-3 text-sm sm:text-base text-slate-600 leading-relaxed max-w-2xl">
              Sube el PDF del plano de la SUC. La aplicación renderiza cada página en alta
              resolución, sigue únicamente el trazado marcado con rotulador fluorescente y agrupa
              cámaras, arquetas y postes por tramos y subtramos sin inventar datos.
            </p>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
            onClick={() => !isLoading && inputRef.current?.click()}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if ((e.key === 'Enter' || e.key === ' ') && !isLoading) {
                e.preventDefault();
                inputRef.current?.click();
              }
            }}
            aria-label="Seleccionar archivo PDF de planos SUC"
            className={`mt-6 border-2 border-dashed rounded-2xl p-6 sm:p-10 text-center cursor-pointer transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2 ${
              isDragging
                ? 'border-sky-600 bg-sky-50/70'
                : 'border-slate-300 bg-slate-50/60 hover:border-sky-500 hover:bg-sky-50/40'
            }`}
          >
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf,.pdf"
              onChange={handleFileChange}
              className="hidden"
              disabled={isLoading}
            />

            <div className="mx-auto w-12 h-12 rounded-xl bg-sky-700 text-white flex items-center justify-center mb-4">
              <FileUp className="w-6 h-6" aria-hidden="true" />
            </div>

            <p className="text-base sm:text-lg font-semibold text-slate-900">
              {isLoading ? 'Cargando documento PDF...' : 'Toca aquí para subir el PDF de la SUC'}
            </p>
            <p className="mt-1.5 text-xs sm:text-sm text-slate-500">
              Planos escaneados, recortes multipágina o PDFs técnicos · Arrastra o selecciona desde
              el móvil
            </p>

            <div className="mt-5 inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-medium">
              <span>Seleccionar archivo PDF</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </div>
          </div>

          {errorMessage && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              {errorMessage}
            </div>
          )}
        </div>

        {/* Format & Field Workflow Reference */}
        <div
          id="formato"
          className="lg:col-span-5 flex flex-col justify-between bg-white border border-slate-200 rounded-2xl p-5 sm:p-8 shadow-sm"
        >
          <div>
            <div className="flex items-center gap-2 text-slate-900 font-display font-semibold text-base sm:text-lg">
              <FileText className="w-5 h-5 text-sky-700 shrink-0" aria-hidden="true" />
              <h2>Formato exacto de salida .TXT</h2>
            </div>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              Respeta la estructura de tramos generales, subtramos de detalle y nomenclatura de
              IDs (con o sin espacio tras «ID» según conste en el plano).
            </p>

            <pre className="mt-4 rounded-xl bg-slate-900 text-slate-100 p-4 text-xs sm:text-sm font-mono leading-relaxed overflow-x-auto tabular-nums">
              {EXAMPLE_TXT}
            </pre>
          </div>

          <div className="mt-6 pt-5 border-t border-slate-200 space-y-3">
            <div className="flex items-start gap-3">
              <Highlighter className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="text-xs sm:text-sm text-slate-600">
                <span className="font-semibold text-slate-900">Solo trazado fluorescente:</span>{' '}
                descarta cámaras o postes fuera del subrayado manual y sigue el orden del recorrido.
              </div>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Revisión editable en pantalla</span>
              <span aria-hidden="true">·</span>
              <span>Copiado rápido</span>
              <span aria-hidden="true">·</span>
              <span>Descarga .TXT</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
