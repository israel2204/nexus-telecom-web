const money = (cents) => (cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fallback = new Map([['€', 128], ['‘', 145], ['’', 146], ['“', 147], ['”', 148], ['•', 149], ['–', 150], ['—', 151]]);
const encode = (text) => Array.from(text, (character) => {
  const code = character.codePointAt(0);
  return (fallback.get(character) ?? (code >= 32 && code <= 255 ? code : 63)).toString(16).padStart(2, '0');
}).join('');

function wrap(text, limit) {
  return text.replace(/\t/g, ' ').split('\n').flatMap((paragraph) => {
    const lines = [];
    let line = '';
    for (const word of paragraph.split(/ +/)) {
      if (line && line.length + word.length + 1 > limit) {
        lines.push(line);
        line = '';
      }
      const parts = word.match(new RegExp('.{1,' + limit + '}', 'gu')) || [''];
      lines.push(...parts.slice(0, -1));
      line += (line && parts[0] ? ' ' : '') + parts.at(-1);
    }
    return [...lines, line];
  });
}

export function quotePdf(request, quote) {
  const pages = [];
  let content;
  let y;
  const text = (value, x, position, size = 10, bold = false, color = '0.06 0.16 0.27') => {
    content.push('BT /F' + (bold ? '2' : '1') + ' ' + size + ' Tf ' + color + ' rg 1 0 0 1 ' +
      x + ' ' + position + ' Tm <' + encode(String(value)) + '> Tj ET');
  };
  const rule = (position) => content.push('0.80 0.85 0.92 RG 42 ' + position + ' m 570 ' + position + ' l S');
  function page() {
    content = [];
    pages.push(content);
    content.push('0.03 0.11 0.21 rg 0 686 612 106 re f', '0.86 0.92 1 rg 42 725 31 31 re f');
    text('N', 51, 734, 17, true);
    text('NEXUS TELECOM INGENIERÍA, S.A.', 86, 744, 14, true, '1 1 1');
    text('Infraestructura de telecomunicaciones | Panamá', 86, 727, 10, false, '0.72 0.83 0.97');
    text('COTIZACIÓN ' + quote.number, 42, 700, 12, true, '0.86 0.92 1');
    text('USD | Página ' + pages.length, 485, 700, 10, false, '1 1 1');
    y = 657;
  }
  function paragraph(value, max = 55) {
    for (const line of wrap(value, max)) {
      if (y < 55) page();
      text(line, 42, y);
      y -= 14;
    }
  }
  function tableHead() {
    text('Concepto', 42, y, 10, true);
    text('Cantidad', 285, y, 10, true);
    text('Precio unitario', 345, y, 10, true);
    text('Subtotal', 460, y, 10, true);
    rule(y - 6);
    y -= 23;
  }

  page();
  text('CLIENTE', 42, y, 10, true);
  text('Emisión ' + quote.issued + '   |   Vence ' + quote.expires, 320, y, 10, true);
  y -= 18;
  paragraph(request.name);
  if (request.company) paragraph(request.company);
  paragraph(request.email + (request.phone ? ' | ' + request.phone : ''));
  paragraph(request.location);
  y -= 18;
  tableHead();
  for (const item of quote.items) {
    const lines = wrap(item.description, 24);
    if (y - lines.length * 13 < 62) {
      page();
      tableHead();
    }
    lines.forEach((line, index) => text(line, 42, y - index * 13));
    text(item.quantity / 1000, 285, y);
    text(money(item.unit), 345, y);
    text(money(item.amount), 460, y);
    y -= lines.length * 13 + 10;
    rule(y + 11);
  }
  if (y < 150) page();
  y -= 10;
  for (const [label, value] of [
    ['Subtotal', quote.subtotal],
    ['Descuento (' + quote.discount / 100 + '%)', quote.discount_total],
    ['Impuesto (' + quote.tax / 100 + '%)', quote.tax_total],
    ['Total USD', quote.total]
  ]) {
    text(label, 310, y, 11, true);
    text(money(value), 460, y, 11, label === 'Total USD');
    y -= 18;
  }
  for (const [label, value] of [['Condiciones comerciales', quote.terms], ['Observaciones', quote.notes]]) {
    if (!value) continue;
    if (y < 92) page();
    y -= 14;
    text(label, 42, y, 11, true);
    y -= 17;
    paragraph(value);
  }

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pages.map((_, index) => 5 + index * 2 + ' 0 R').join(' ') + '] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
  ];
  for (const commands of pages) {
    const stream = commands.join('\n') + '\n';
    const streamId = objects.length + 2;
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ' + streamId + ' 0 R >>');
    objects.push('<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream');
  }
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = pdf.length;
    pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
    return offset;
  });
  const xref = pdf.length;
  pdf += 'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n';
  pdf += offsets.map((offset) => String(offset).padStart(10, '0') + ' 00000 n \n').join('');
  pdf += 'trailer\n<< /Size ' + (objects.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return new TextEncoder().encode(pdf);
}
