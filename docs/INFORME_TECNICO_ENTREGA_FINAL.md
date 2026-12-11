# Informe técnico — Entrega final finANTzas Web

**Asignatura:** Taller de Proyecto de Especialidad, AIEP  
**Fecha:** 11 de diciembre de 2026  
**Repositorio:** https://github.com/Jocelyn-011/finantzas-web  
**Sitio publicado:** https://jocelyn-011.github.io/finantzas-web/

## Alcance aplicado

La versión definitiva conserva la identidad visual petrol/turquesa y la navegación responsive del producto publicado. El prototipo inicial se utilizó solo como referencia funcional; no fue modificado. El respaldo Git previo a esta entrega se identificó mediante la rama `backup/pre-final-delivery-20261211` y la etiqueta `backup-pre-final-delivery-20261211`.

## Cambios implementados

| Área | Implementación |
| --- | --- |
| Reglas de gasto hormiga | Se agregó el motor `finance-core.js`. RN-02 clasifica automáticamente micro-transacciones de hasta $15.000 CLP repetidas más de tres veces por semana. RN-03 clasifica automáticamente suscripciones mensuales de entretenimiento. |
| Cálculos | Cada gasto conserva monto unitario y frecuencia. Las compras semanales se proyectan con 52/12 semanas por mes; los gastos mensuales se multiplican por 12 para el anual; los únicos no se convierten artificialmente en recurrentes. El anual se calcula directamente desde 52 semanas, sin multiplicar valores mensuales ya redondeados. |
| Simulador | Los escenarios 25%, 50% y 100% calculan el ahorro exclusivamente sobre el gasto hormiga. El anual se calcula desde la base anual exacta, para evitar diferencias de redondeo. |
| Presupuestos | Las alertas se activan en ≥75% (preventiva) y ≥100% (crítica), globalmente y por categoría. |
| Analítica | Los anillos se generan a partir de movimientos registrados por categoría y medio de pago. El Sankey se redibuja con los mismos datos, separando gasto esencial y hormiga. |
| Persistencia | `localStorage` continúa como respaldo local. Con Supabase configurado y usuario autenticado, los movimientos se sincronizan en la tabla `transactions` bajo RLS. |
| Autenticación | Se agregó interfaz de inicio y creación de cuenta usando Supabase Auth cuando se proporciona URL y clave anon. No se incluyeron credenciales. |
| API/NFC | Se agregó una simulación de eventos REST/NFC que registra transacciones locales y muestra un payload HTTP 201 simulado. No realiza pagos, NFC real ni conexión bancaria. |
| Adaptabilidad | Se conservaron la barra lateral en escritorio y la navegación inferior en móvil, con componentes nuevos adaptados a ambos formatos. |

## Archivos modificados o agregados

- `index.html`: formularios, visualizaciones dinámicas, autenticación y simulación REST/NFC.
- `app.js`: integración de interfaz, persistencia local/Supabase y renderizado de datos.
- `finance-core.js`: reglas, proyecciones y cálculo presupuestario reutilizable.
- `final-delivery.css`: estilos para los componentes de la entrega.
- `supabase-schema.sql`: metadatos de frecuencia, cálculo, regla y origen de las transacciones.
- `tests/finance-core.test.js`: pruebas automatizadas del motor.

## Pruebas ejecutadas

| Caso | Tipo | Resultado esperado | Resultado ejecutado |
| --- | --- | --- | --- |
| RN-02 con $3.500 y 4 veces/semana | Positiva | Se clasifica automáticamente como hormiga. | Aprobada. |
| RN-02 con $30.000 y 5 veces/semana | Negativa | No se clasifica como hormiga por superar el umbral. | Aprobada. |
| RN-03 con suscripción mensual de entretenimiento | Positiva | Se clasifica automáticamente como hormiga. | Aprobada. |
| Frecuencia semanal, mensual y única | Positiva/regresión | Mensual y anual respetan cada tipo de frecuencia. | Aprobada. |
| Simulador al 50% | Regresión | Usa solo la base mensual de gastos hormiga. | Aprobada. |
| Alertas 74,9%, 75% y 100% | Límite | Controlado, preventivo y crítico respectivamente. | Aprobada; se corrigió una comparación que redondeaba 74,9% a 75%. |

Los resultados reales de ejecución quedan registrados por el comando `node tests/finance-core.test.js` durante la validación de entrega.

## Publicación y verificación

- Commit de entrega publicado: `b11bc46` (`feat: complete final financial rules and validation`).
- Respaldo remoto publicado: rama `backup/pre-final-delivery-20261211` y etiqueta `backup-pre-final-delivery-20261211`.
- GitHub Pages fue consultado después de la publicación y respondió **HTTP 200**. La página publicada referencia `finance-core.js` y `final-delivery.css`, confirmando que la versión de entrega está disponible en la URL informada.

## Limitaciones reales

- Supabase no pudo validarse contra un proyecto real porque este repositorio no contiene URL, clave anon ni una cuenta de pruebas autorizada. La integración queda preparada, pero requiere configurar esos datos y ejecutar el esquema SQL en el proyecto Supabase.
- GitHub Pages hospeda una aplicación estática; las conexiones bancarias y NFC son deliberadamente simuladas. Una integración real requeriría consentimiento OAuth, un backend seguro y proveedores autorizados.
- Los datos locales se mantienen por navegador mediante `localStorage`; sin Supabase configurado no se comparten automáticamente entre dispositivos.
- La revisión visual local con navegador no pudo ejecutarse en este entorno por aislamiento de `localhost`; el diseño responsive se preservó mediante las reglas CSS existentes y deberá verificarse visualmente una vez actualizado GitHub Pages.
