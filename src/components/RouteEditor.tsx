import React, { useMemo, useState } from 'react';
import {
  Copy,
  Check,
  Download,
  RotateCcw,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  AlertTriangle,
  Eye,
  CheckCircle,
} from 'lucide-react';
import type { RouteSection } from '../types/survey';
import { createUid, sectionsToTxt, txtToSections } from '../utils/routeFormatter';

interface RouteEditorProps {
  sections: RouteSection[];
  rawTxt: string;
  pdfFileName: string | null;
  isAnalyzing: boolean;
  onUpdateSections: (nextSections: RouteSection[]) => void;
  onUpdateRawTxt: (nextTxt: string) => void;
  onJumpToPage: (pageNumber: number) => void;
  onCopyTxt: () => Promise<void>;
  onDownloadTxt: () => void;
  onResetWorkspace: () => void;
  copied: boolean;
}

export const RouteEditor: React.FC<RouteEditorProps> = ({
  sections,
  rawTxt,
  isAnalyzing,
  onUpdateSections,
  onUpdateRawTxt,
  onJumpToPage,
  onCopyTxt,
  onDownloadTxt,
  onResetWorkspace,
  copied,
}) => {
  const [editorTab, setEditorTab] = useState<'structured' | 'txt'>('structured');
  const [confirmReset, setConfirmReset] = useState(false);

  const stats = useMemo(() => {
    let itemsCount = 0;
    let reviewCount = 0;
    for (const sec of sections) {
      for (const it of sec.items) {
        itemsCount += 1;
        if (it.needsReview) reviewCount += 1;
      }
    }
    return {
      sectionsCount: sections.length,
      itemsCount,
      reviewCount,
    };
  }, [sections]);

  const handleSectionLabelChange = (sectionId: string, label: string) => {
    const next = sections.map((sec) =>
      sec.id === sectionId
        ? {
            ...sec,
            label,
            kind: /^tramo\s+\d+\.\d+/i.test(label.trim()) ? ('subtramo' as const) : ('tramo' as const),
          }
        : sec
    );
    onUpdateSections(next);
  };

  const handleDeleteSection = (sectionId: string) => {
    onUpdateSections(sections.filter((sec) => sec.id !== sectionId));
  };

  const handleMoveSection = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= sections.length) return;
    const next = [...sections];
    const [removed] = next.splice(index, 1);
    next.splice(target, 0, removed);
    onUpdateSections(next);
  };

  const handleAddSection = (kind: 'tramo' | 'subtramo') => {
    const tramoNumbers = sections
      .map((s) => {
        const m = s.label.match(/tramo\s+(\d+)/i);
        return m ? Number(m[1]) : 0;
      })
      .filter((n) => n > 0);
    const maxTramo = tramoNumbers.length > 0 ? Math.max(...tramoNumbers) : 1;

    const label =
      kind === 'tramo'
        ? `Tramo ${sections.length === 0 ? 1 : maxTramo + 1}:`
        : `Tramo ${maxTramo}.${sections.filter((s) => s.kind === 'subtramo').length + 1}`;

    onUpdateSections([
      ...sections,
      {
        id: createUid('sec'),
        label,
        kind,
        items: [
          {
            id: createUid('item'),
            rawText: '',
            elementType: 'CR',
            needsReview: false,
            reviewReason: '',
          },
        ],
      },
    ]);
  };

  const handleItemTextChange = (sectionId: string, itemId: string, rawText: string) => {
    const next = sections.map((sec) =>
      sec.id === sectionId
        ? {
            ...sec,
            items: sec.items.map((it) => (it.id === itemId ? { ...it, rawText } : it)),
          }
        : sec
    );
    onUpdateSections(next);
  };

  const handleConfirmItem = (sectionId: string, itemId: string) => {
    const next = sections.map((sec) =>
      sec.id === sectionId
        ? {
            ...sec,
            items: sec.items.map((it) =>
              it.id === itemId
                ? {
                    ...it,
                    rawText: it.rawText.replace(/\s*\[REVISAR\]/gi, '').trim(),
                    needsReview: false,
                    reviewReason: '',
                  }
                : it
            ),
          }
        : sec
    );
    onUpdateSections(next);
  };

  const handleDeleteItem = (sectionId: string, itemId: string) => {
    const next = sections.map((sec) =>
      sec.id === sectionId
        ? { ...sec, items: sec.items.filter((it) => it.id !== itemId) }
        : sec
    );
    onUpdateSections(next);
  };

  const handleMoveItem = (sectionId: string, itemIdx: number, delta: -1 | 1) => {
    const next = sections.map((sec) => {
      if (sec.id !== sectionId) return sec;
      const target = itemIdx + delta;
      if (target < 0 || target >= sec.items.length) return sec;
      const items = [...sec.items];
      const [removed] = items.splice(itemIdx, 1);
      items.splice(target, 0, removed);
      return { ...sec, items };
    });
    onUpdateSections(next);
  };

  const handleAddItem = (sectionId: string) => {
    const next = sections.map((sec) =>
      sec.id === sectionId
        ? {
            ...sec,
            items: [
              ...sec.items,
              {
                id: createUid('item'),
                rawText: '',
                elementType: 'CR',
                needsReview: false,
                reviewReason: '',
              },
            ],
          }
        : sec
    );
    onUpdateSections(next);
  };

  const handleRawTxtChange = (val: string) => {
    onUpdateRawTxt(val);
  };

  const handleSwitchTab = (tab: 'structured' | 'txt') => {
    if (tab === 'structured' && editorTab === 'txt') {
      onUpdateSections(txtToSections(rawTxt, sections));
    } else if (tab === 'txt' && editorTab === 'structured') {
      onUpdateRawTxt(sectionsToTxt(sections));
    }
    setEditorTab(tab);
  };

  const hasContent = rawTxt.trim().length > 0 || sections.length > 0;

  return (
    <div className="bg-white border border-slate-200 rounded-2xl shadow-sm flex flex-col overflow-hidden">
      {/* Header & Mode Segmented Switcher */}
      <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-bold text-slate-900">
            Recorrido extraído
          </h2>
          <div className="flex items-center gap-2 text-xs text-slate-500 tabular-nums mt-0.5">
            <span>{stats.sectionsCount} tramos</span>
            <span aria-hidden="true">·</span>
            <span>{stats.itemsCount} elementos</span>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Modo de edición"
          className="inline-flex items-center p-1 bg-slate-100 rounded-xl"
        >
          <button
            type="button"
            role="tab"
            aria-selected={editorTab === 'structured'}
            onClick={() => handleSwitchTab('structured')}
            className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              editorTab === 'structured'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Estructurado
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={editorTab === 'txt'}
            onClick={() => handleSwitchTab('txt')}
            className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 ${
              editorTab === 'txt'
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Texto .TXT
          </button>
        </div>
      </div>

      {/* Review Alert Summary */}
      {stats.reviewCount > 0 && (
        <div className="mx-4 mt-3 rounded-xl border border-amber-300 bg-amber-50/80 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-amber-900">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" aria-hidden="true" />
            <span>
              <strong className="font-semibold tabular-nums">{stats.reviewCount}</strong>{' '}
              {stats.reviewCount === 1
                ? 'elemento marcado para revisar sobre el plano.'
                : 'elementos marcados para revisar sobre el plano.'}
            </span>
          </div>
        </div>
      )}

      {/* Editor Body */}
      <div className="p-4 flex-1 overflow-y-auto max-h-[60vh] lg:max-h-[62vh]">
        {!hasContent && !isAnalyzing ? (
          <div className="py-10 px-4 text-center">
            <p className="text-sm font-medium text-slate-800">
              Aún no hay recorrido extraído
            </p>
            <p className="mt-1.5 text-xs text-slate-500 max-w-xs mx-auto leading-relaxed">
              Pulsa «Analizar pág.» o «Analizar todas» en el visor para leer los CR, arquetas y
              postes del trazado fluorescente, o añade tramos manualmente.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => handleAddSection('tramo')}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Añadir Tramo 1</span>
              </button>
            </div>
          </div>
        ) : editorTab === 'txt' ? (
          <div className="space-y-2">
            <label htmlFor="raw-txt-editor" className="block text-xs font-medium text-slate-600">
              Edición directa del archivo .TXT (una línea por tramo o elemento)
            </label>
            <textarea
              id="raw-txt-editor"
              value={rawTxt}
              onChange={(e) => handleRawTxtChange(e.target.value)}
              rows={16}
              spellCheck={false}
              placeholder={`Tramo 1:\nCR9 (ID 11227415)\nCR6 (ID 11227356)\nTramo 1.1\nCR5`}
              className="w-full min-h-[340px] rounded-xl border border-slate-300 bg-slate-50 focus:bg-white p-3.5 text-sm font-mono text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-sky-600 tabular-nums"
            />
          </div>
        ) : (
          <div className="space-y-4">
            {sections.map((section, sIdx) => (
              <div
                key={section.id}
                className="rounded-xl border border-slate-200 bg-slate-50/50 overflow-hidden"
              >
                {/* Section Header */}
                <div className="px-3 py-2 bg-slate-100/80 border-b border-slate-200 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <input
                      type="text"
                      value={section.label}
                      onChange={(e) => handleSectionLabelChange(section.id, e.target.value)}
                      aria-label={`Nombre de ${section.label}`}
                      className="w-full min-h-[40px] bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-sm font-mono font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-sky-600"
                    />
                    {section.pageNumber && (
                      <button
                        type="button"
                        onClick={() => onJumpToPage(section.pageNumber!)}
                        title={`Ir a la página ${section.pageNumber}`}
                        className="min-h-[40px] px-2 text-xs text-slate-600 hover:text-sky-700 whitespace-nowrap shrink-0 tabular-nums"
                      >
                        Pág. {section.pageNumber}
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleMoveSection(sIdx, -1)}
                      disabled={sIdx === 0}
                      aria-label="Subir tramo"
                      className="min-h-[40px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-slate-600 hover:bg-white disabled:opacity-30"
                    >
                      <ArrowUp className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleMoveSection(sIdx, 1)}
                      disabled={sIdx === sections.length - 1}
                      aria-label="Bajar tramo"
                      className="min-h-[40px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-slate-600 hover:bg-white disabled:opacity-30"
                    >
                      <ArrowDown className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSection(section.id)}
                      aria-label={`Eliminar ${section.label}`}
                      className="min-h-[40px] min-w-[38px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-red-700 hover:bg-white"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {/* Elements List */}
                <div className="divide-y divide-slate-200/80 bg-white">
                  {section.items.map((item, iIdx) => (
                    <div key={item.id} className="px-3 py-2 space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-mono text-slate-400 w-5 text-right tabular-nums shrink-0">
                          {iIdx + 1}
                        </span>
                        <input
                          type="text"
                          value={item.rawText}
                          placeholder="Ej: CR9 (ID 11227415) o L1787015 N108 (ID11357340)"
                          onChange={(e) =>
                            handleItemTextChange(section.id, item.id, e.target.value)
                          }
                          aria-label={`Elemento ${iIdx + 1} de ${section.label}`}
                          className={`flex-1 min-w-0 min-h-[44px] px-2.5 py-1.5 rounded-lg border text-sm font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-sky-600 ${
                            item.needsReview
                              ? 'border-amber-300 bg-amber-50/50 text-slate-900'
                              : 'border-slate-200 bg-white text-slate-900'
                          }`}
                        />
                        <button
                          type="button"
                          onClick={() => handleMoveItem(section.id, iIdx, -1)}
                          disabled={iIdx === 0}
                          aria-label="Subir elemento"
                          className="min-h-[44px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30 shrink-0"
                        >
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleMoveItem(section.id, iIdx, 1)}
                          disabled={iIdx === section.items.length - 1}
                          aria-label="Bajar elemento"
                          className="min-h-[44px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 disabled:opacity-30 shrink-0"
                        >
                          <ArrowDown className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteItem(section.id, item.id)}
                          aria-label="Eliminar elemento"
                          className="min-h-[44px] min-w-[36px] inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-red-700 hover:bg-red-50 shrink-0"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      {item.needsReview && (
                        <div className="pl-6 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-800">
                          <span className="inline-flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-700 shrink-0" aria-hidden="true" />
                            <span>
                              Revisar{item.reviewReason ? `: ${item.reviewReason}` : ''}
                            </span>
                          </span>
                          <div className="flex items-center gap-2">
                            {item.pageNumber && (
                              <button
                                type="button"
                                onClick={() => onJumpToPage(item.pageNumber!)}
                                className="inline-flex items-center gap-1 text-sky-700 font-medium hover:underline py-1"
                              >
                                <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                                <span>Ver pág. {item.pageNumber}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleConfirmItem(section.id, item.id)}
                              className="inline-flex items-center gap-1 text-emerald-700 font-medium hover:underline py-1"
                            >
                              <CheckCircle className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>Validar</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                {/* Add Item Row */}
                <div className="px-3 py-1.5 bg-slate-50/70 border-t border-slate-200/80">
                  <button
                    type="button"
                    onClick={() => handleAddItem(section.id)}
                    className="min-h-[40px] px-2 text-xs font-medium text-sky-700 hover:text-sky-800 inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Añadir elemento</span>
                  </button>
                </div>
              </div>
            ))}

            {/* Add Tramo / Subtramo Controls */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleAddSection('tramo')}
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Añadir tramo</span>
              </button>
              <button
                type="button"
                onClick={() => handleAddSection('subtramo')}
                className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Añadir subtramo</span>
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Export & Reset Footer */}
      <div className="px-4 py-3 border-t border-slate-200 bg-slate-50/80 space-y-2.5">
        <div className="hidden lg:grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onCopyTxt}
            disabled={!rawTxt.trim()}
            className="min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-900 text-sm font-medium inline-flex items-center justify-center gap-2 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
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
            onClick={onDownloadTxt}
            disabled={!rawTxt.trim()}
            className="min-h-[44px] px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>Descargar .TXT</span>
          </button>
        </div>

        <div className="flex items-center justify-between pt-0.5">
          {confirmReset ? (
            <div className="w-full flex items-center justify-between gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
              <span>¿Descartar plano y recorrido actual?</span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 bg-white text-slate-700 font-medium"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmReset(false);
                    onResetWorkspace();
                  }}
                  className="min-h-[36px] px-2.5 rounded-lg bg-red-700 text-white font-medium"
                >
                  Sí, limpiar
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                if (hasContent) {
                  setConfirmReset(true);
                } else {
                  onResetWorkspace();
                }
              }}
              className="w-full min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs sm:text-sm font-medium inline-flex items-center justify-center gap-2 transition-colors"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>Limpiar / Nuevo PDF</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
