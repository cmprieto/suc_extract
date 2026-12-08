import * as pdfjsLib from 'pdfjs-dist';
import pdfjsWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfjsWorker;

export type PdfDocumentProxy = pdfjsLib.PDFDocumentProxy;

export async function loadPdfFromFile(file: File): Promise<PdfDocumentProxy> {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({
    data: arrayBuffer,
    useSystemFonts: true,
  });
  return loadingTask.promise;
}

export async function renderPdfPageToCanvas(
  pdfDoc: PdfDocumentProxy,
  pageNumber: number,
  canvas: HTMLCanvasElement,
  scale: number,
  rotation: 0 | 90 | 180 | 270
): Promise<{ width: number; height: number; cancel: () => void }> {
  const page = await pdfDoc.getPage(pageNumber);
  const totalRotation = (page.rotate + rotation) % 360;
  const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
  const viewport = page.getViewport({ scale: scale * pixelRatio, rotation: totalRotation });
  const cssViewport = page.getViewport({ scale, rotation: totalRotation });

  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  canvas.style.width = `${Math.floor(cssViewport.width)}px`;
  canvas.style.height = `${Math.floor(cssViewport.height)}px`;

  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('No se pudo inicializar el lienzo de visualización.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const renderTask = page.render({
    canvasContext: ctx,
    canvas,
    viewport,
  });

  await renderTask.promise;

  return {
    width: Math.floor(cssViewport.width),
    height: Math.floor(cssViewport.height),
    cancel: () => renderTask.cancel(),
  };
}

export async function renderPdfPageForVision(
  pdfDoc: PdfDocumentProxy,
  pageNumber: number,
  rotation: 0 | 90 | 180 | 270
): Promise<{ base64: string; mimeType: 'image/jpeg' }> {
  const page = await pdfDoc.getPage(pageNumber);
  const totalRotation = (page.rotate + rotation) % 360;
  const baseViewport = page.getViewport({ scale: 1, rotation: totalRotation });

  // Target ~2400px on the longest side for crisp OCR of CR/Pole IDs while keeping mobile memory safe
  const maxDimension = Math.max(baseViewport.width, baseViewport.height);
  const targetDimension = 2400;
  const idealScale = Math.min(Math.max(targetDimension / maxDimension, 1.5), 3.2);

  const viewport = page.getViewport({ scale: idealScale, rotation: totalRotation });

  const offscreen = document.createElement('canvas');
  offscreen.width = Math.floor(viewport.width);
  offscreen.height = Math.floor(viewport.height);

  const ctx = offscreen.getContext('2d', { alpha: false });
  if (!ctx) {
    throw new Error('No se pudo crear la imagen de alta resolución para el análisis.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, offscreen.width, offscreen.height);

  await page.render({
    canvasContext: ctx,
    canvas: offscreen,
    viewport,
  }).promise;

  const dataUrl = offscreen.toDataURL('image/jpeg', 0.9);
  const base64 = dataUrl.replace(/^data:image\/jpeg;base64,/, '');

  // Free canvas memory promptly on mobile devices
  offscreen.width = 0;
  offscreen.height = 0;

  return {
    base64,
    mimeType: 'image/jpeg',
  };
}
