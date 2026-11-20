import { join } from 'path';
import PDFDocument from 'pdfkit';
import { ItineraryPdfContent, PdfLine, PdfMoneyTable } from './itinerary-pdf';

/**
 * ITN-28: draws the itinerary PDF from its content (itinerary-pdf.ts) on A4
 * pages. The text is set in Noto Sans (SIL Open Font License, see
 * fonts/OFL.txt), which covers Latin with accents, Greek and Cyrillic.
 * nest-cli.json copies the fonts into dist next to this file.
 */
export const PDF_FONTS = {
  regular: join(__dirname, 'fonts', 'NotoSans-Regular.ttf'),
  bold: join(__dirname, 'fonts', 'NotoSans-Bold.ttf'),
};

const COLORS = {
  ink: '#1c2430',
  muted: '#5b6676',
  accent: '#1f5f8b',
  rule: '#d5dbe3',
};

const MARGIN = 50;
/** Room kept free at the bottom of each page for the footer. */
const FOOTER_SPACE = 30;

/** Characters the font can draw: Latin, Greek, Cyrillic, and shared signs. */
const SUPPORTED =
  /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Common}\p{Script=Inherited}]/u;
const PICTOGRAPHIC = /\p{Extended_Pictographic}/u;

/**
 * Replaces each character the font cannot draw (Arabic, emoji and other
 * scripts) with "?", so the reader sees that something was there instead of
 * an empty box. Team decision: only Latin-based text is supported in the PDF.
 */
export function toPrintable(text: string): string {
  return [...text]
    .map((char) =>
      SUPPORTED.test(char) && !PICTOGRAPHIC.test(char) ? char : '?',
    )
    .join('');
}

export interface RenderOptions {
  /** Tests turn compression off to look inside the file. */
  compress?: boolean;
}

export function renderItineraryPdf(
  content: ItineraryPdfContent,
  options: RenderOptions = {},
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: MARGIN,
      bufferPages: true,
      compress: options.compress ?? true,
      info: { Title: toPrintable(content.title), Creator: 'GIU Travel' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    try {
      doc.registerFont('regular', PDF_FONTS.regular);
      doc.registerFont('bold', PDF_FONTS.bold);
      new Layout(doc).draw(content);
      doc.end();
    } catch (error) {
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

class Layout {
  private readonly width: number;

  constructor(private readonly doc: PDFKit.PDFDocument) {
    this.width = doc.page.width - 2 * MARGIN;
  }

  draw(content: ItineraryPdfContent): void {
    this.doc
      .font('bold')
      .fontSize(20)
      .fillColor(COLORS.ink)
      .text(toPrintable(content.title), MARGIN, MARGIN, { width: this.width });
    this.doc.moveDown(0.5);
    for (const fact of content.facts) this.row(fact, { labelWidth: 90 });

    this.section('Days');
    if (content.days.length === 0) this.muted('No days have been added.');
    for (const day of content.days) this.day(day);

    if (content.groups.length > 0) {
      this.section('City groups');
      for (const group of content.groups) this.row(group, { labelWidth: 200 });
    }

    this.section('Budget');
    for (const table of content.budget.asEntered) this.table(table);
    if (content.budget.converted) this.table(content.budget.converted);
    this.muted(content.budget.note);

    this.footers(content.footer);
  }

  private day(day: ItineraryPdfContent['days'][number]): void {
    this.ensureSpace(60);
    this.doc.moveDown(0.6);
    this.doc
      .font('bold')
      .fontSize(12)
      .fillColor(COLORS.accent)
      .text(toPrintable(day.heading), MARGIN, this.doc.y, {
        width: this.width,
      });
    if (day.notes) this.muted(day.notes);

    for (const activity of day.activities) {
      const title = [activity.time, activity.name].filter(Boolean).join('  ');
      this.row(
        { label: title, value: activity.cost ?? '' },
        { bold: true, labelWidth: this.width - 130 },
      );
      this.muted(activity.description, 12);
    }
    for (const cost of day.costs) this.row(cost, { labelWidth: 300 });
    if (day.total) {
      this.row({ label: 'Day total', value: day.total }, { bold: true });
    }
  }

  private table(table: PdfMoneyTable): void {
    this.ensureSpace(130);
    this.doc.moveDown(0.6);
    this.doc
      .font('bold')
      .fontSize(10.5)
      .fillColor(COLORS.ink)
      .text(toPrintable(table.heading), MARGIN, this.doc.y, {
        width: this.width,
      });
    for (const row of table.rows) this.row(row, { labelWidth: 200 });
    this.rule();
    this.row({ label: 'Total', value: table.total }, { bold: true });
  }

  /** A heading that starts a new part of the document. */
  private section(title: string): void {
    this.ensureSpace(80);
    this.doc.moveDown(1.2);
    this.doc
      .font('bold')
      .fontSize(14)
      .fillColor(COLORS.accent)
      .text(title, MARGIN, this.doc.y, { width: this.width });
    this.rule(COLORS.accent);
  }

  /** A label on the left and its value on the right of the same line. */
  private row(
    line: PdfLine,
    { bold = false, labelWidth = 200 }: { bold?: boolean; labelWidth?: number },
  ): void {
    const label = toPrintable(line.label);
    const value = toPrintable(line.value);
    const valueWidth = this.width - labelWidth - 10;
    this.doc.font(bold ? 'bold' : 'regular').fontSize(9.5);
    const height = Math.max(
      this.doc.heightOfString(label, { width: labelWidth }),
      this.doc.heightOfString(value, { width: valueWidth }),
    );
    this.ensureSpace(height + 4);

    const top = this.doc.y + 2;
    this.doc
      .fillColor(COLORS.ink)
      .text(label, MARGIN, top, { width: labelWidth });
    this.doc.text(value, MARGIN + labelWidth + 10, top, {
      width: valueWidth,
      align: 'right',
    });
    this.doc.x = MARGIN;
    this.doc.y = top + height + 2;
  }

  private muted(text: string, indent = 0): void {
    const printable = toPrintable(text);
    this.doc.font('regular').fontSize(9);
    this.ensureSpace(
      this.doc.heightOfString(printable, { width: this.width - indent }) + 2,
    );
    this.doc
      .fillColor(COLORS.muted)
      .text(printable, MARGIN + indent, this.doc.y + 1, {
        width: this.width - indent,
      });
    this.doc.x = MARGIN;
  }

  private rule(color = COLORS.rule): void {
    const y = this.doc.y + 2;
    this.doc
      .moveTo(MARGIN, y)
      .lineTo(MARGIN + this.width, y)
      .lineWidth(0.8)
      .strokeColor(color)
      .stroke();
    this.doc.y = y + 4;
  }

  /** Starts a new page when the next block would run into the footer. */
  private ensureSpace(height: number): void {
    const bottom = this.doc.page.height - MARGIN - FOOTER_SPACE;
    if (this.doc.y + height > bottom) {
      this.doc.addPage();
      this.doc.y = MARGIN;
    }
  }

  /** "Exported on … · Page 1 of 3" at the bottom of every page. */
  private footers(text: string): void {
    const range = this.doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      this.doc.switchToPage(i);
      // Writing below the bottom margin would otherwise add a new page.
      const margins = this.doc.page.margins;
      const bottom = margins.bottom;
      margins.bottom = 0;
      this.doc
        .font('regular')
        .fontSize(8)
        .fillColor(COLORS.muted)
        .text(
          `${toPrintable(text)} · Page ${i + 1} of ${range.count}`,
          MARGIN,
          this.doc.page.height - MARGIN + 10,
          { width: this.width, align: 'center', lineBreak: false },
        );
      margins.bottom = bottom;
    }
  }
}
