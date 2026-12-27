import { jsPDF } from 'jspdf';

export interface PdfReportSection {
  heading: string;
  body: string;
}

export function buildReportPdf(
  title: string,
  sections: PdfReportSection[],
  subtitle = 'Meridian Desk · Intelligence Product'
): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 16;
  const contentWidth = pageWidth - marginX * 2;
  const topMargin = 20;
  const bottomLimit = pageHeight - 18;

  // Clean brand masthead bar
  doc.setFillColor(11, 18, 32); // #0B1220
  doc.rect(0, 0, pageWidth, 12, 'F');
  doc.setFillColor(15, 76, 92); // #0F4C5C
  doc.rect(0, 12, pageWidth, 1.5, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(226, 232, 240);
  doc.text('MERIDIAN DESK', marginX, 7.8);

  const generatedLabel = `${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text(generatedLabel, pageWidth - marginX, 7.8, { align: 'right' });

  let y = topMargin + 3;

  // Subtitle kicker
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 76, 92);
  doc.text(subtitle.toUpperCase(), marginX, y);
  y += 7;

  // Title (wrapped cleanly)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  const titleLines = doc.splitTextToSize(title, contentWidth) as string[];
  doc.text(titleLines, marginX, y);
  y += titleLines.length * 7.2 + 2;

  // Hairline rule under header
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.line(marginX, y, pageWidth - marginX, y);
  y += 8;

  const ensureSpace = (neededMm: number) => {
    if (y + neededMm > bottomLimit) {
      doc.addPage();
      y = topMargin;
    }
  };

  for (const section of sections) {
    // Keep heading with at least first ~14mm of body text
    ensureSpace(20);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(15, 23, 42);
    const headingLines = doc.splitTextToSize(section.heading, contentWidth) as string[];
    doc.text(headingLines, marginX, y);
    y += headingLines.length * 5.2 + 1.5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(51, 65, 85);

    const paragraphs = section.body.split('\n');
    for (const para of paragraphs) {
      const trimmed = para.trim();
      if (!trimmed) {
        y += 2.5;
        continue;
      }
      const wrapped = doc.splitTextToSize(trimmed, contentWidth) as string[];
      for (const line of wrapped) {
        ensureSpace(5);
        doc.text(line, marginX, y);
        y += 4.6;
      }
      y += 1.4;
    }

    y += 4;
  }

  // Page footers with Page X of Y
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.25);
    doc.line(marginX, pageHeight - 13, pageWidth - marginX, pageHeight - 13);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text('Meridian Desk · Strategic Research & Intelligence Report', marginX, pageHeight - 8.5);
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - marginX, pageHeight - 8.5, { align: 'right' });
  }

  return doc;
}

export function downloadReportPdf(
  filename: string,
  title: string,
  sections: PdfReportSection[],
  subtitle?: string
): void {
  const safeName = filename.toLowerCase().endsWith('.pdf') ? filename : `${filename}.pdf`;
  const doc = buildReportPdf(title, sections, subtitle);
  const blob = doc.output('blob');
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = safeName;
  link.rel = 'noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
