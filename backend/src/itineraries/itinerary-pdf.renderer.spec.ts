import { existsSync } from 'fs';
import { ItineraryPdfContent, PdfDay } from './itinerary-pdf';
import {
  PDF_FONTS,
  renderItineraryPdf,
  toPrintable,
} from './itinerary-pdf.renderer';

const day = (n: number): PdfDay => ({
  heading: `Day ${n} · Sun 20 Dec 2026 · Cairo`,
  notes: 'Arrive in the evening',
  activities: [
    {
      time: '09:30',
      name: 'Giza Pyramids',
      description: 'Guided tour of the plateau',
      cost: '1,500.00 EGP',
    },
  ],
  costs: [{ label: 'Food', value: '300.00 EGP' }],
  total: '1,800.00 EGP (about 36.00 USD)',
});

const content = (extra: Partial<ItineraryPdfContent> = {}) => ({
  fileName: 'five-days-in-egypt.pdf',
  title: 'Five days in Egypt',
  facts: [{ label: 'Countries', value: 'Egypt' }],
  days: [day(1)],
  groups: [{ label: 'Day 1 · Cairo', value: '1 day · 1,800.00 EGP' }],
  budget: {
    asEntered: [
      {
        heading: 'In EGP',
        rows: [{ label: 'Food', value: '300.00 EGP' }],
        total: '1,800.00 EGP',
      },
    ],
    converted: null,
    note: 'Exchange rates are unavailable.',
  },
  footer: 'Exported on Fri 20 Nov 2026 from GIU Travel',
  ...extra,
});

/** Uncompressed PDF text, so the page objects can be counted. */
const render = async (extra: Partial<ItineraryPdfContent> = {}) =>
  (await renderItineraryPdf(content(extra), { compress: false })).toString(
    'latin1',
  );
const pageCount = (pdf: string) => pdf.match(/\/Type \/Page\b/g)?.length ?? 0;

describe('itinerary PDF renderer (ITN-28)', () => {
  it('has its fonts next to it', () => {
    expect(existsSync(PDF_FONTS.regular)).toBe(true);
    expect(existsSync(PDF_FONTS.bold)).toBe(true);
  });

  it('draws a complete A4 PDF with the title in its metadata', async () => {
    const pdf = await render();

    expect(pdf.startsWith('%PDF-')).toBe(true);
    expect(pdf.trimEnd().endsWith('%%EOF')).toBe(true);
    expect(pdf).toMatch(/\/MediaBox \[0 0 595\.28 841\.89\]/);
    expect(pdf).toContain('Five days in Egypt');
    expect(pdf).toContain('NotoSans');
    expect(pageCount(pdf)).toBe(1);
  });

  it('continues on new pages for a long itinerary', async () => {
    const days = Array.from({ length: 60 }, (_, i) => day(i + 1));

    const pdf = await render({ days });

    expect(pageCount(pdf)).toBeGreaterThan(5);
  });

  it('draws an itinerary with no days or costs', async () => {
    const pdf = await render({
      days: [],
      groups: [],
      budget: { asEntered: [], converted: null, note: 'No costs.' },
    });

    expect(pageCount(pdf)).toBe(1);
  });

  it('does not fail on text the font cannot draw', async () => {
    const pdf = await render({
      title: 'رحلة 😀',
      days: [{ ...day(1), notes: 'مرحبا' }],
    });

    expect(pdf.startsWith('%PDF-')).toBe(true);
  });

  it('compresses the file by default', async () => {
    const compressed = await renderItineraryPdf(content());
    const plain = await renderItineraryPdf(content(), { compress: false });

    expect(compressed.length).toBeLessThan(plain.length);
  });

  describe('toPrintable', () => {
    it.each([
      ['Café à Paris', 'Café à Paris'],
      ['Kraków, İstanbul', 'Kraków, İstanbul'],
      ['Αθήνα and Москва', 'Αθήνα and Москва'],
      ['1,500.00 EGP · Day 1–2', '1,500.00 EGP · Day 1–2'],
      ['رحلة', '????'],
      ['Trip 😀!', 'Trip ?!'],
      ['東京', '??'],
    ])('%s is drawn as %s', (text, expected) => {
      expect(toPrintable(text)).toBe(expected);
    });
  });
});
