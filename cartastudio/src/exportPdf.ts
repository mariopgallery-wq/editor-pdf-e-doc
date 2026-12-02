import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import type { Annotation, FontName } from './types';

function parseHexColor(hex: string) {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map(v => v + v).join('') : clean;
  const value = Number.parseInt(full, 16);
  if (!Number.isFinite(value)) return rgb(0.08, 0.1, 0.13);
  return rgb(((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255);
}

function linesFor(text: string, font: PDFFont, fontSize: number, maxWidth: number): string[] {
  const paragraphs = text.replace(/\r/g, '').split('\n');
  const result: string[] = [];
  for (const paragraph of paragraphs) {
    if (!paragraph) { result.push(''); continue; }
    const words = paragraph.split(/\s+/);
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidth || !line) {
        line = candidate;
      } else {
        result.push(line);
        line = word;
      }
      // A single unbroken token may be wider than the target. Split it safely by character.
      if (font.widthOfTextAtSize(line, fontSize) > maxWidth) {
        let chunk = '';
        for (const character of line) {
          const next = chunk + character;
          if (chunk && font.widthOfTextAtSize(next, fontSize) > maxWidth) {
            result.push(chunk);
            chunk = character;
          } else chunk = next;
        }
        line = chunk;
      }
    }
    if (line) result.push(line);
  }
  return result;
}

function fitText(text: string, font: PDFFont, requestedSize: number, maxWidth: number, maxHeight: number, singleLine: boolean) {
  let size = Math.max(5, Math.min(96, requestedSize));
  const width = Math.max(2, maxWidth);
  if (singleLine) {
    const value = text.replace(/[\r\n]+/g, ' ');
    while (font.widthOfTextAtSize(value, size) > width && size > 1) size = Math.max(1, size - 0.5);
    return { size, lines: [value] };
  }
  let lines = linesFor(text, font, size, width);
  for (let attempt = 0; attempt < 48; attempt++) {
    lines = linesFor(text, font, size, width);
    if (lines.length * size * 1.22 <= maxHeight || size <= 2) break;
    size = Math.max(2, size - 0.5);
  }
  const maxLines = Math.max(1, Math.floor(maxHeight / (size * 1.22)));
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines);
    const last = lines.length - 1;
    while (lines[last].length && font.widthOfTextAtSize(`${lines[last]}…`, size) > width) lines[last] = lines[last].slice(0, -1);
    lines[last] = `${lines[last]}…`;
  }
  return { size, lines };
}

function drawAnnotation(page: PDFPage, annotation: Annotation, fonts: Record<FontName, PDFFont>) {
  const { width, height } = page.getSize();
  const x = Math.max(0, Math.min(width, annotation.x * width));
  const top = Math.max(0, Math.min(height, annotation.y * height));
  const boxWidth = Math.max(8, Math.min(width - x, annotation.w * width));
  const boxHeight = Math.max(8, Math.min(height - top, annotation.h * height));
  const font = fonts[annotation.font] || fonts.Helvetica;
  const fitted = fitText(annotation.text, font, annotation.fontSize, boxWidth - 4, boxHeight - 2, annotation.kind !== 'text');
  const color = parseHexColor(annotation.color);
  const lineHeight = fitted.size * 1.22;
  const boxBottom = height - top - boxHeight;
  const blockHeight = fitted.lines.length * lineHeight;
  const verticalOffset = Math.max(0, (boxHeight - blockHeight) / 2);

  fitted.lines.forEach((line, index) => {
    const measured = font.widthOfTextAtSize(line, fitted.size);
    let textX = x + 2;
    if (annotation.align === 'center') textX = x + Math.max(2, (boxWidth - measured) / 2);
    if (annotation.align === 'right') textX = x + Math.max(2, boxWidth - measured - 2);
    const baseline = boxBottom + verticalOffset + blockHeight - (index + 1) * lineHeight + fitted.size * 0.18;
    page.drawText(line, { x: textX, y: baseline, size: fitted.size, font, color, maxWidth: Math.max(2, boxWidth - 4) });
  });

  if (annotation.kind === 'field' || annotation.underline) {
    page.drawLine({
      start: { x, y: boxBottom + 1.5 },
      end: { x: x + boxWidth, y: boxBottom + 1.5 },
      thickness: 0.65,
      color
    });
  }
}

export async function exportAnnotatedPdf(pdfBytes: ArrayBuffer, annotations: Annotation[], formValues: Record<string, string | boolean> = {}): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(pdfBytes, { updateMetadata: false });
  const fonts: Record<FontName, PDFFont> = {
    Helvetica: await pdfDoc.embedFont(StandardFonts.Helvetica),
    TimesRoman: await pdfDoc.embedFont(StandardFonts.TimesRoman),
    Courier: await pdfDoc.embedFont(StandardFonts.Courier)
  };
  for (const annotation of annotations) {
    const page = pdfDoc.getPage(annotation.page - 1);
    if (page) drawAnnotation(page, annotation, fonts);
  }
  if (Object.keys(formValues).length) {
    const form = pdfDoc.getForm();
    for (const [fieldName, value] of Object.entries(formValues)) {
      try {
        const field = form.getField(fieldName);
        const fieldType = field.constructor.name;
        if (fieldType === 'PDFTextField' && typeof value === 'string') (field as any).setText(value);
        else if (fieldType === 'PDFCheckBox') value ? (field as any).check() : (field as any).uncheck();
        else if ((fieldType === 'PDFDropdown' || fieldType === 'PDFOptionList' || fieldType === 'PDFRadioGroup') && typeof value === 'string') {
          if (value) (field as any).select(value);
          else (field as any).clear?.();
        }
      } catch (error) {
        console.warn(`Campo modulo non esportato: ${fieldName}`, error);
      }
    }
    try { form.updateFieldAppearances(fonts.Helvetica); } catch { /* alcuni moduli XFA o proprietari non sono aggiornabili da pdf-lib */ }
  }
  return pdfDoc.save({ useObjectStreams: true });
}
