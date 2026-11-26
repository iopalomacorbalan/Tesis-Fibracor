import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import {
  PDF_COLORS, PAGE, drawHeader, paginarTodo, sectionTitle,
  fmtMoney, fmtDate, fmtNumber, ensureSpace,
} from "./helpers";
import type { PresupuestoConRelaciones } from "@/types/database";
import {
  precioUnitario, subtotalItem, calcularTotales, alicuotaItem,
} from "@/modules/presupuestos/calculos";

export interface PdfPresupuestoOptions {
  mostrarStock: boolean;
}

export async function generarPdfPresupuesto(args: {
  presupuesto: PresupuestoConRelaciones;
  options?: Partial<PdfPresupuestoOptions>;
}): Promise<jsPDF> {
  const { presupuesto: p } = args;
  const mostrarStock = args.options?.mostrarStock ?? p.mostrar_stock_pdf ?? false;
  const moneda = (p.moneda ?? "ARS") as "ARS" | "USD";
  const items = p.items ?? [];
  const condicion = p.condicion_iva ?? "Responsable Inscripto";
  const esRI = condicion === "Responsable Inscripto";
  const margenG = p.margen_global;

  const doc = new jsPDF({ unit: "mm", format: "a4" });
  let y = await drawHeader(doc, "Presupuesto", p.presupuesto_id);

  // ====== DATOS ======
  y = sectionTitle(doc, "Datos del presupuesto", y);

  doc.setFontSize(8);
  doc.setTextColor(...PDF_COLORS.muted);
  doc.text("CLIENTE", PAGE.margin, y);
  doc.text("FECHA", PAGE.width - PAGE.margin - 50, y);
  y += 4;
  doc.setFontSize(11);
  doc.setTextColor(...PDF_COLORS.text);
  doc.setFont("helvetica", "bold");
  doc.text(p.cliente?.nombre ?? "—", PAGE.margin, y);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text(fmtDate(p.fecha), PAGE.width - PAGE.margin - 50, y);
  y += 5;
  doc.setFontSize(9);
  if (p.cliente?.cuit) { doc.text(`CUIT: ${p.cliente.cuit}`, PAGE.margin, y); y += 4; }
  doc.text(`Condición IVA: ${condicion}`, PAGE.margin, y);
  y += 4;
  doc.setTextColor(...PDF_COLORS.muted);
  let infoMoneda = `Moneda: ${moneda}   ·   Validez: ${p.validez_dias ?? 15} días`;
  if (moneda === "USD" && p.tc_billete) {
    infoMoneda += `   ·   TC Billete: $ ${fmtNumber(p.tc_billete, 2)}`;
  }
  doc.text(infoMoneda, PAGE.margin, y);
  y += 7;

  // ====== TABLA DE ÍTEMS ======
  // En RI mostramos P. Unit. neto + IVA%; en CF/Exento mostramos P. Unit. final (con IVA).
  const head: string[] = ["#", "Descripción", "Cant.", "Un."];
  if (mostrarStock) head.push("Stock");
  if (esRI) {
    head.push("P. Unit.", "IVA", "Subtotal");
  } else {
    head.push("P. Unit.", "Subtotal");
  }

  const body = items.map((it, i) => {
    const puNeto = precioUnitario(it, margenG);
    const subNeto = subtotalItem(it, margenG);
    const ali = alicuotaItem(it);
    const row: string[] = [
      String(i + 1),
      it.descripcion,
      fmtNumber(it.cantidad),
      it.unidad ?? "ud.",
    ];
    if (mostrarStock) {
      row.push(it.item ? fmtNumber(it.item.stock_disponible ?? 0, 0) : "—");
    }
    if (esRI) {
      // neto, alícuota, subtotal neto
      row.push(fmtMoney(puNeto, moneda), ali === 0 ? "Exento" : `${ali}%`, fmtMoney(subNeto, moneda));
    } else {
      // precio final con IVA incluido
      const puFinal = puNeto * (1 + ali / 100);
      const subFinal = subNeto * (1 + ali / 100);
      row.push(fmtMoney(puFinal, moneda), fmtMoney(subFinal, moneda));
    }
    return row;
  });

  const totales = calcularTotales(p, items);

  // columnas alineadas a derecha (cantidades e importes)
  const colStyles: Record<number, any> = { 0: { cellWidth: 8, halign: "center" }, 2: { halign: "right" } };
  if (mostrarStock) {
    colStyles[4] = { halign: "right" };
    colStyles[5] = { halign: "right" };
    colStyles[6] = { halign: "right" };
    if (esRI) colStyles[7] = { halign: "right" };
  } else {
    colStyles[4] = { halign: "right" };
    colStyles[5] = { halign: "right" };
    if (esRI) colStyles[6] = { halign: "right" };
  }

  autoTable(doc, {
    startY: y,
    head: [head],
    body,
    margin: { left: PAGE.margin, right: PAGE.margin },
    styles: { fontSize: 8, cellPadding: 2, textColor: PDF_COLORS.text as any },
    headStyles: { fillColor: PDF_COLORS.primary as any, textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [245, 247, 250] },
    columnStyles: colStyles,
  });

  // ====== TOTALES ======
  let yT = (doc as any).lastAutoTable.finalY + 6;
  yT = ensureSpace(doc, yT, 30);
  const xLabel = PAGE.width - PAGE.margin - 70;
  const xVal = PAGE.width - PAGE.margin;

  doc.setDrawColor(...PDF_COLORS.muted);
  doc.line(xLabel, yT, xVal, yT);
  yT += 5;

  if (esRI) {
    // Subtotal neto
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...PDF_COLORS.text);
    doc.text("Subtotal (neto)", xLabel, yT);
    doc.text(fmtMoney(totales.ventaTotal, moneda), xVal, yT, { align: "right" });
    yT += 5;

    // IVA desglosado por alícuota
    const alicuotas = Object.keys(totales.ivaPorAlicuota).sort((a, b) => Number(b) - Number(a));
    for (const a of alicuotas) {
      doc.setTextColor(...PDF_COLORS.muted);
      doc.text(`IVA ${a}%`, xLabel, yT);
      doc.text(fmtMoney(totales.ivaPorAlicuota[a], moneda), xVal, yT, { align: "right" });
      yT += 5;
    }

    // Total con IVA
    doc.line(xLabel, yT, xVal, yT);
    yT += 5;
    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...PDF_COLORS.text);
    doc.text("TOTAL", xLabel, yT);
    doc.text(fmtMoney(totales.totalConIva, moneda), xVal, yT, { align: "right" });
    yT += 8;
  } else {
    // CF / Exento: un único total final (IVA incluido, sin discriminar)
    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...PDF_COLORS.text);
    doc.text("TOTAL", xLabel, yT);
    doc.text(fmtMoney(totales.totalConIva, moneda), xVal, yT, { align: "right" });
    yT += 6;
    doc.setFontSize(7);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...PDF_COLORS.muted);
    doc.text("IVA incluido", xVal, yT, { align: "right" });
    yT += 6;
  }

  // ====== OBSERVACIONES ======
  if (p.observaciones) {
    yT = ensureSpace(doc, yT, 20);
    doc.setFontSize(8);
    doc.setTextColor(...PDF_COLORS.muted);
    doc.text("OBSERVACIONES", PAGE.margin, yT);
    yT += 4;
    doc.setFontSize(9);
    doc.setTextColor(...PDF_COLORS.text);
    const lineas = doc.splitTextToSize(p.observaciones, PAGE.width - PAGE.margin * 2);
    doc.text(lineas, PAGE.margin, yT);
  }

  paginarTodo(doc);
  return doc;
}
