import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import {
  PDF_COLORS, PAGE, COMPANY, BANCOS, drawHeader, paginarTodo, sectionTitle,
  fmtMoney, fmtDate, fmtNumber, ensureSpace,
} from "./helpers";
import type { PresupuestoConRelaciones } from "@/types/database";
import {
  precioUnitario, subtotalItem, calcularTotales, alicuotaItem,
} from "@/modules/presupuestos/calculos";

export interface PdfPresupuestoOptions {
  mostrarStock: boolean;
  incluirEquivalencia: boolean;  // mostrar el total convertido con el TC
  incluirBancos: boolean;        // mostrar los datos bancarios
}

export async function generarPdfPresupuesto(args: {
  presupuesto: PresupuestoConRelaciones;
  options?: Partial<PdfPresupuestoOptions>;
}): Promise<jsPDF> {
  const { presupuesto: p } = args;
  const mostrarStock = args.options?.mostrarStock ?? p.mostrar_stock_pdf ?? false;
  const incluirEquivalencia = args.options?.incluirEquivalencia ?? false;
  const incluirBancos = args.options?.incluirBancos ?? false;
  const moneda = (p.moneda ?? "ARS") as "ARS" | "USD";
  const otraMoneda: "ARS" | "USD" = moneda === "USD" ? "ARS" : "USD";
  const tc = p.tc_billete ?? null;
  const items = p.items ?? [];
  const condicion = p.condicion_iva ?? "Responsable Inscripto";
  const esRI = condicion === "Responsable Inscripto";
  const margenG = p.margen_global;

  const doc = new jsPDF({ unit: "mm", format: "a4" });

  // ====== ENCABEZADO (logo a la izq, título a la der) ======
  let y = await drawHeader(doc, "Presupuesto", p.presupuesto_id);

  // Datos de la empresa debajo del título (derecha), sin pisar el título/código.
  doc.setFontSize(8);
  doc.setFont("helvetica", "bold");
  doc.setTextColor(...PDF_COLORS.text);
  doc.text(COMPANY.razonSocial, PAGE.width - PAGE.margin, 29, { align: "right" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...PDF_COLORS.muted);
  doc.text(`CUIT ${COMPANY.cuit}${COMPANY.email ? "  ·  " + COMPANY.email : ""}`,
    PAGE.width - PAGE.margin, 33, { align: "right" });

  // ====== DATOS DEL CLIENTE / PRESUPUESTO ======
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
  if (tc) infoMoneda += `   ·   TC Billete: $ ${fmtNumber(tc, 2)}`;
  doc.text(infoMoneda, PAGE.margin, y);
  y += 7;

  // ====== TABLA DE ÍTEMS ======
  const head: string[] = ["#", "Descripción", "Cant.", "Un."];
  if (mostrarStock) head.push("Stock");
  if (esRI) head.push("P. Unit.", "IVA", "Subtotal");
  else head.push("P. Unit.", "Subtotal");

  const ctxMoneda = { monedaPres: moneda, tc: tc };
  // URL de ficha técnica por fila (para links clickeables en la columna Descripción).
  const fichasPorFila: (string | null)[] = [];
  const body = items.map((it, i) => {
    const puNeto = precioUnitario(it, margenG, ctxMoneda);
    const subNeto = subtotalItem(it, margenG, ctxMoneda);
    const ali = alicuotaItem(it);
    const sku = (it.item as any)?.sku as string | undefined;
    const marca = (it.item as any)?.marca as string | undefined;
    const ficha = ((it.item as any)?.ficha_tecnica_url as string | undefined) || null;
    fichasPorFila[i] = ficha;
    // 1ª línea: descripción (es el link si hay ficha). 2ª línea: marca + SKU.
    const meta = [marca ? `Marca: ${marca}` : null, sku ? `SKU: ${sku}` : null].filter(Boolean).join("  ·  ");
    const descCell = meta ? `${it.descripcion}\n${meta}` : it.descripcion;
    const row: string[] = [
      String(i + 1), descCell, fmtNumber(it.cantidad), it.unidad ?? "ud.",
    ];
    if (mostrarStock) row.push(it.item ? fmtNumber(it.item.stock_disponible ?? 0, 0) : "—");
    if (esRI) {
      row.push(fmtMoney(puNeto, moneda), ali === 0 ? "Exento" : `${ali}%`, fmtMoney(subNeto, moneda));
    } else {
      const puFinal = puNeto * (1 + ali / 100);
      const subFinal = subNeto * (1 + ali / 100);
      row.push(fmtMoney(puFinal, moneda), fmtMoney(subFinal, moneda));
    }
    return row;
  });

  const totales = calcularTotales(p, items);

  const colStyles: Record<number, any> = { 0: { cellWidth: 8, halign: "center" }, 2: { halign: "right" } };
  if (mostrarStock) {
    colStyles[4] = { halign: "right" }; colStyles[5] = { halign: "right" };
    colStyles[6] = { halign: "right" }; if (esRI) colStyles[7] = { halign: "right" };
  } else {
    colStyles[4] = { halign: "right" }; colStyles[5] = { halign: "right" };
    if (esRI) colStyles[6] = { halign: "right" };
  }

  const hayFichas = fichasPorFila.some(Boolean);

  autoTable(doc, {
    startY: y, head: [head], body,
    margin: { left: PAGE.margin, right: PAGE.margin },
    styles: { fontSize: 8, cellPadding: 2, textColor: PDF_COLORS.text as any },
    headStyles: { fillColor: PDF_COLORS.primary as any, textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: PDF_COLORS.bg_light as any },
    // Pintar la 1ª línea de la descripción (col 1) como enlace cuando el ítem
    // tiene ficha técnica, y colocar un área clickeable sobre la celda.
    didParseCell: (data: any) => {
      if (data.section === "body" && data.column.index === 1) {
        const url = fichasPorFila[data.row.index];
        if (url) data.cell.styles.textColor = PDF_COLORS.primary as any;
      }
    },
    didDrawCell: (data: any) => {
      if (data.section === "body" && data.column.index === 1) {
        const url = fichasPorFila[data.row.index];
        if (url) {
          // Línea bajo la primera línea de texto (la descripción) para que se vea como link.
          const lineY = data.cell.y + 2 + 3.2;
          const textW = doc.getTextWidth(String((items[data.row.index]?.descripcion) ?? ""));
          const w = Math.min(textW, data.cell.width - 4);
          doc.setDrawColor(...PDF_COLORS.primary);
          doc.setLineWidth(0.2);
          doc.line(data.cell.x + 2, lineY, data.cell.x + 2 + w, lineY);
          // Área clickeable sobre toda la celda.
          doc.link(data.cell.x, data.cell.y, data.cell.width, data.cell.height, { url });
        }
      }
    },
  });

  // Nota al pie de la tabla si hay fichas enlazadas.
  if (hayFichas) {
    const yNota = (doc as any).lastAutoTable.finalY + 2;
    doc.setFontSize(6.5);
    doc.setFont("helvetica", "italic");
    doc.setTextColor(...PDF_COLORS.muted);
    doc.text("Los ítems subrayados enlazan a la ficha técnica del producto (hacé clic sobre la descripción).",
      PAGE.margin, yNota);
    doc.setFont("helvetica", "normal");
  }

  // ====== TOTALES ======
  let yT = (doc as any).lastAutoTable.finalY + (hayFichas ? 9 : 6);
  yT = ensureSpace(doc, yT, 34);
  const xLabel = PAGE.width - PAGE.margin - 70;
  const xVal = PAGE.width - PAGE.margin;

  doc.setDrawColor(...PDF_COLORS.border);
  doc.line(xLabel, yT, xVal, yT);
  yT += 5;

  if (esRI) {
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...PDF_COLORS.text);
    doc.text("Subtotal (neto)", xLabel, yT);
    doc.text(fmtMoney(totales.ventaTotal, moneda), xVal, yT, { align: "right" });
    yT += 5;

    const alicuotas = Object.keys(totales.ivaPorAlicuota).sort((a, b) => Number(b) - Number(a));
    for (const a of alicuotas) {
      doc.setTextColor(...PDF_COLORS.muted);
      doc.text(`IVA ${a}%`, xLabel, yT);
      doc.text(fmtMoney(totales.ivaPorAlicuota[a], moneda), xVal, yT, { align: "right" });
      yT += 5;
    }

    doc.line(xLabel, yT, xVal, yT);
    yT += 5;
    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...PDF_COLORS.text);
    doc.text("TOTAL", xLabel, yT);
    doc.text(fmtMoney(totales.totalConIva, moneda), xVal, yT, { align: "right" });
    yT += 7;
  } else {
    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...PDF_COLORS.text);
    doc.text("TOTAL", xLabel, yT);
    doc.text(fmtMoney(totales.totalConIva, moneda), xVal, yT, { align: "right" });
    yT += 5;
    doc.setFontSize(7);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...PDF_COLORS.muted);
    doc.text("IVA incluido", xVal, yT, { align: "right" });
    yT += 6;
  }

  // ====== EQUIVALENCIA EN LA OTRA MONEDA (opcional, con TC) ======
  if (incluirEquivalencia && tc && tc > 0) {
    const equiv = moneda === "USD" ? totales.totalConIva * tc : totales.totalConIva / tc;
    doc.setFillColor(...PDF_COLORS.bg_light);
    doc.roundedRect(xLabel - 2, yT - 1, (xVal - xLabel) + 4, 9, 1.5, 1.5, "F");
    doc.setFontSize(8);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...PDF_COLORS.muted);
    doc.text(`Equivale a ${otraMoneda}`, xLabel, yT + 4);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(...PDF_COLORS.text);
    doc.text(fmtMoney(equiv, otraMoneda), xVal, yT + 4, { align: "right" });
    yT += 11;
    doc.setFontSize(6.5);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(...PDF_COLORS.muted);
    doc.text(`Conversión de referencia al TC $ ${fmtNumber(tc, 2)}. No constituye el valor final de la operación.`,
      xVal, yT, { align: "right" });
    yT += 5;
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
    yT += lineas.length * 4 + 3;
  }

  // ====== DATOS BANCARIOS (opcional) ======
  if (incluirBancos) {
    yT = ensureSpace(doc, yT, 10 + BANCOS.length * 20);
    yT = sectionTitle(doc, "Datos para transferencia", yT + 2);

    const colW = (PAGE.width - PAGE.margin * 2 - 6) / 2;
    const startY = yT;
    BANCOS.forEach((b, i) => {
      const col = i % 2;
      const x = PAGE.margin + col * (colW + 6);
      const by = startY + Math.floor(i / 2) * 26;

      doc.setDrawColor(...PDF_COLORS.border);
      doc.setFillColor(...PDF_COLORS.bg_light);
      doc.roundedRect(x, by, colW, 23, 2, 2, "FD");

      doc.setFontSize(9);
      doc.setFont("helvetica", "bold");
      doc.setTextColor(...PDF_COLORS.text);
      doc.text(b.banco, x + 3, by + 5);

      doc.setFontSize(7.5);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(...PDF_COLORS.muted);
      let ly = by + 9.5;
      const linea = (label: string, val: string) => {
        doc.setFont("helvetica", "normal");
        doc.setTextColor(...PDF_COLORS.muted);
        doc.text(label, x + 3, ly);
        doc.setFont("helvetica", "bold");
        doc.setTextColor(...PDF_COLORS.text);
        doc.text(val, x + 22, ly);
        ly += 4;
      };
      linea("Titular", b.titular);
      linea("CBU", b.cbu);
      linea("Alias", b.alias);
      linea("Cuenta", `${b.tipo} ${b.cuenta}`);
    });
    yT = startY + Math.ceil(BANCOS.length / 2) * 26;
  }

  paginarTodo(doc);
  return doc;
}
