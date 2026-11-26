-- =========================================================================
-- 079_fix_remitido_pruebas.sql
-- Corrección puntual de datos de PRUEBA.
--
-- Durante las pruebas, al confirmar se marcaron como remitido=true ítems
-- que en realidad no se entregaron (no había stock). Esto los dejaba fuera
-- del flujo de "Remitir" posterior aunque el material ya hubiera ingresado.
--
-- Este script vuelve remitido=false en los ítems de los presupuestos de
-- prueba, para poder probar el circuito completo desde cero.
--
-- OJO: esto es solo para los presupuestos de prueba. Revisá la lista antes
-- de correrlo. Si ya hay presupuestos reales con entregas reales, NO los
-- incluyas.
-- =========================================================================

-- 1) Mirar qué hay (solo lectura) — opcional, para revisar antes:
-- SELECT p.presupuesto_id, pi.descripcion, pi.remitido
-- FROM presupuestos p JOIN presupuesto_items pi ON pi.presupuesto_id = p.id
-- WHERE p.presupuesto_id IN ('PRES-001','PRES-002');

-- 2) Resetear remitido en los presupuestos de prueba:
UPDATE public.presupuesto_items pi
SET remitido = false
FROM public.presupuestos p
WHERE pi.presupuesto_id = p.id
  AND p.presupuesto_id IN ('PRES-001', 'PRES-002');
