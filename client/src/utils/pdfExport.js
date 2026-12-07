import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

const pdfCur = (symbol) => (symbol === '₹' || !symbol ? 'Rs.' : symbol);

export function exportGSTInvoicePDF(sale, shop = {}) {
  const doc = new jsPDF();
  const cur = pdfCur(shop.currency_symbol);

  // Header band
  doc.setFillColor(5, 150, 105);
  doc.rect(0, 0, 210, 34, 'F');

  let textStartX = 14;
  if (shop.logo && shop.logo.startsWith('data:image/')) {
    try {
      const fmt = shop.logo.includes('image/png') ? 'PNG' : 'JPEG';
      doc.addImage(shop.logo, fmt, 14, 5, 24, 24);
      textStartX = 43;
    } catch {
      // ignore invalid image
    }
  }

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text(shop.name || 'Sundaram Shop', textStartX, 14);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`${shop.address || ''} | Ph: ${shop.phone || ''}`, textStartX, 21);
  if (shop.gstin) {
    doc.text(`GSTIN: ${shop.gstin}`, textStartX, 27);
  }

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('TAX INVOICE', 196, 15, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.text(`#${sale.invoice_no}`, 196, 22, { align: 'right' });
  doc.text(`Date: ${sale.sale_date}`, 196, 28, { align: 'right' });

  doc.setTextColor(30, 41, 59);
  doc.setFontSize(10);
  doc.text(`Billed To: ${sale.customer_name || 'Walk-in Customer'}`, 14, 44);
  doc.text(`Payment Mode: ${String(sale.payment_mode || 'cash').toUpperCase()}`, 196, 44, { align: 'right' });

  const rows = (sale.items || []).map((item, idx) => [
    idx + 1,
    item.product_name,
    `${item.quantity} ${item.unit || ''}`,
    `${cur}${Number(item.sold_rate).toFixed(2)}`,
    `${Number(item.gst_percent || 0)}%`,
    `${cur}${Number(item.gst_amount || 0).toFixed(2)}`,
    `${cur}${Number(item.line_total).toFixed(2)}`
  ]);

  autoTable(doc, {
    startY: 50,
    head: [['#', 'Item', 'Qty', 'Rate', 'GST%', 'Tax', 'Amount']],
    body: rows,
    theme: 'striped',
    headStyles: { fillColor: [15, 23, 42], textColor: 255 },
    styles: { fontSize: 9, cellPadding: 3 },
    columnStyles: {
      0: { cellWidth: 10 },
      3: { halign: 'right' },
      4: { halign: 'right' },
      5: { halign: 'right' },
      6: { halign: 'right', fontStyle: 'bold' }
    }
  });

  const y = doc.lastAutoTable.finalY + 8;
  const cgst = (Number(sale.gst_amount || 0) / 2).toFixed(2);
  doc.setFontSize(9.5);
  doc.text(`Subtotal: ${cur}${Number(sale.subtotal || 0).toFixed(2)}`, 196, y, { align: 'right' });
  doc.text(`CGST + SGST: ${cur}${cgst} + ${cur}${cgst}`, 196, y + 6, { align: 'right' });
  if (Number(sale.discount_amount || 0) > 0) {
    doc.text(`Discount: -${cur}${Number(sale.discount_amount).toFixed(2)}`, 196, y + 12, { align: 'right' });
  }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(5, 150, 105);
  doc.text(`Grand Total: ${cur}${Number(sale.total_amount || 0).toFixed(2)}`, 196, y + 20, { align: 'right' });

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(100, 116, 139);
  doc.text('Thank you for shopping with us!', 105, 282, { align: 'center' });

  doc.save(`${sale.invoice_no || 'invoice'}.pdf`);
}

export function getWhatsAppInvoiceLink(sale, shop = {}, phone = '') {
  const cur = shop.currency_symbol || '₹';
  const lines = (sale.items || [])
    .map((i) => `• ${i.product_name} x ${i.quantity} = ${cur}${Number(i.line_total).toFixed(2)}`)
    .join('\n');
  const msg = `*${shop.name || 'Sundaram Shop'}*\nInvoice: *${sale.invoice_no}* (${sale.sale_date})\nCustomer: ${sale.customer_name}\n\n${lines}\n\nGST: ${cur}${Number(sale.gst_amount || 0).toFixed(2)}\n*Total: ${cur}${Number(sale.total_amount || 0).toFixed(2)}* (${String(sale.payment_mode).toUpperCase()})\nThank you!`;
  const cleanPhone = String(phone || '').replace(/\D/g, '');
  const prefix = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
  return `https://wa.me/${prefix}?text=${encodeURIComponent(msg)}`;
}

export function getWhatsAppUdhaarReminder(customer, shop = {}, lang = 'en') {
  const cur = shop.currency_symbol || '₹';
  const bal = Number(customer.current_balance || 0).toFixed(2);
  const msg =
    lang === 'hi'
      ? `नमस्ते ${customer.name} जी,\n${shop.name || 'Sundaram Shop'} में आपका उधार खाता बकाया राशि *${cur}${bal}* है। कृपया सुविधा अनुसार भुगतान करें। धन्यवाद!`
      : `Namaste ${customer.name},\nFriendly reminder from *${shop.name || 'Sundaram Shop'}*: your pending udhaar balance is *${cur}${bal}*. Please clear at your convenience. Thank you!`;
  const cleanPhone = String(customer.phone || '').replace(/\D/g, '');
  const prefix = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;
  return `https://wa.me/${prefix}?text=${encodeURIComponent(msg)}`;
}

export function getSmsUdhaarReminder(customer, shop = {}, lang = 'en') {
  const cur = shop.currency_symbol || '₹';
  const bal = Number(customer.current_balance || 0).toFixed(2);
  const msg =
    lang === 'hi'
      ? `${shop.name || 'Sundaram Shop'}: नमस्ते ${customer.name}, आपका बकाया उधार ${cur}${bal} है। कृपया भुगतान करें।`
      : `${shop.name || 'Sundaram Shop'}: Hi ${customer.name}, your pending balance is ${cur}${bal}. Please pay at your convenience.`;
  return `sms:${customer.phone || ''}?body=${encodeURIComponent(msg)}`;
}
