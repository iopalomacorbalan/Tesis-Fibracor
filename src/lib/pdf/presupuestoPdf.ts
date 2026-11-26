import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import {
  PDF_COLORS, PAGE, drawHeader, paginarTodo, sectionTitle,
  fmtMoney, fmtDate, fmtNumber, ensureSpace,
} from "./helpers";
import type { PresupuestoConRelaciones } from "@/types/database";
import { precioUnitario, subtotalItem, calcularTotales } from "@/modules/presupuestos/calculos";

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
  doc.setTextColor(...PDF_COLORS.muted);
  doc.text(`Moneda: ${moneda}   ·   Validez: ${p.validez_dias ?? 15} días`, PAGE.margin, y);
  y += 7;

  // ====== TABLA DE ÍTEMS ======
  const head = mostrarStock
    ? [["#", "Descripción", "Cant.", "Un.", "Stock", "P. Unit.", "Subtotal"]]
    : [["#", "Descripción", "Cant.", "Un.", "P. Unit.", "Subtotal"]];

  const body = items.map((it, i) => {
    const pu = precioUnitario(it, p.margen_global);
    const sub = subtotalItem(it, p.margen_global);
    const base = [
      String(i + 1),
      it.descripcion,
      fmtNumber(it.cantidad),
      it.unidad ?? "ud.",
    ];
    if (mostrarStock) {
      base.push(it.item ? fmtNumber(it.item.stock_disponible ?? 0, 0) : "—");
    }
    base.push(fmtMoney(pu, moneda), fmtMoney(sub, moneda));
    return base;
  });

  const totales = calcularTotales(p, items);

  autoTable(doc, {
    startY: y,
    head,
    body,
    margin: { left: PAGE.margin, right: PAGE.margin },
    styles: { fontSize: 8, cellPadding: 2, textColor: PDF_COLORS.text as any },
    headStyles: { fillColor: PDF_COLORS.primary as any, textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [245, 247, 250] },
    columnStyles: mostrarStock
      ? {
          0: { cellWidth: 8, halign: "center" },
          2: { halign: "right" }, 4: { halign: "right" },
          5: { halign: "right" }, 6: { halign: "right" },
        }
      : {
          0: { cellWidth: 8, halign: "center" },
          2: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" },
        },
  });

  // ====== TOTAL ======
  let yT = (doc as any).lastAutoTable.finalY + 6;
  yT = ensureSpace(doc, yT, 20);
  const xTot = PAGE.width - PAGE.margin - 70;
  doc.setDrawColor(...PDF_COLORS.muted);
  doc.line(xTot, yT, PAGE.width - PAGE.margin, yT);
  yT += 6;
  doc.setFontSize(12);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(...PDF_COLORS.text);
  doc.text("TOTAL", xTot, yT);
  doc.text(fmtMoney(totales.ventaTotal, moneda), PAGE.width - PAGE.margin, yT, { align: "right" });
  yT += 8;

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
