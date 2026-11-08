import { parseCsv } from './csv';

describe('parseCsv', () => {
  it('reads a header and rows, with CRLF and no trailing newline', () => {
    expect(
      parseCsv('code,name\r\nEG,Egypt\r\nAE,United Arab Emirates'),
    ).toEqual([
      { code: 'EG', name: 'Egypt' },
      { code: 'AE', name: 'United Arab Emirates' },
    ]);
  });

  it('handles quotes, commas inside quotes, a BOM and blank lines', () => {
    const text = '\uFEFFid,name\n1,"Kingdom Centre, ""Sky Bridge"""\n\n';
    expect(parseCsv(text)).toEqual([
      { id: '1', name: 'Kingdom Centre, "Sky Bridge"' },
    ]);
  });

  it('keeps values as written apart from surrounding spaces', () => {
    expect(parseCsv('city_id,name\n new_york , Römerberg ')).toEqual([
      { city_id: 'new_york', name: 'Römerberg' },
    ]);
  });

  it('rejects a row with the wrong number of values', () => {
    expect(() => parseCsv('a,b\n1,2,3')).toThrow(
      'Row 2 has 3 values; the header has 2',
    );
  });

  it('rejects an unclosed quote', () => {
    expect(() => parseCsv('a\n"open')).toThrow('not closed');
  });
});
