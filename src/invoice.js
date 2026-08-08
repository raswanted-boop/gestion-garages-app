import jsPDF from 'jspdf';

const fmt = (n) => new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(Math.round(n || 0)) + ' F';

/**
 * lines: [{ label, qty, unitPrice }]
 */
export function downloadInvoice({ kind, invoiceNumber, date, garage, partnerName, lines, total, extraNote }) {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const marginX = 20;
  const rightX = 210 - marginX;
  let y = 20;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.text(garage?.name || 'Réseau Garages', marginX, y);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  if (garage?.city) doc.text(garage.city, marginX, y + 6);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(kind === 'reparation' ? 'FACTURE — RÉPARATION' : 'FACTURE — VENTE', rightX, y, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  doc.text(`N° ${invoiceNumber || '—'}`, rightX, y + 7, { align: 'right' });
  doc.text(`Date : ${date}`, rightX, y + 13, { align: 'right' });

  y = 45;
  doc.setDrawColor(200);
  doc.line(marginX, y, rightX, y);
  y += 8;

  doc.setFont('helvetica', 'bold');
  doc.text('Client', marginX, y);
  doc.setFont('helvetica', 'normal');
  doc.text(partnerName || 'Client de passage', marginX + 25, y);
  y += 10;

  doc.setFont('helvetica', 'bold');
  doc.text('Désignation', marginX, y);
  doc.text('Qté', 125, y, { align: 'right' });
  doc.text('P.U.', 160, y, { align: 'right' });
  doc.text('Total', rightX, y, { align: 'right' });
  y += 3;
  doc.line(marginX, y, rightX, y);
  y += 7;

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10);
  lines.forEach((l) => {
    if (y > 265) { doc.addPage(); y = 20; }
    doc.text(String(l.label), marginX, y, { maxWidth: 95 });
    doc.text(String(l.qty), 125, y, { align: 'right' });
    doc.text(fmt(l.unitPrice), 160, y, { align: 'right' });
    doc.text(fmt(l.qty * l.unitPrice), rightX, y, { align: 'right' });
    y += 7;
  });

  y += 3;
  doc.line(marginX, y, rightX, y);
  y += 10;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text('TOTAL', 160, y, { align: 'right' });
  doc.text(fmt(total), rightX, y, { align: 'right' });

  if (extraNote) {
    y += 12;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.text(extraNote, marginX, y, { maxWidth: 170 });
  }

  doc.setFontSize(8);
  doc.setTextColor(150);
  doc.text('Document généré automatiquement — Réseau Garages', marginX, 287);

  doc.save(`${(invoiceNumber || 'facture').replace(/\s+/g, '_')}.pdf`);
}
