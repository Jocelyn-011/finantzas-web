"use strict";

const assert = require("node:assert/strict");
const Core = require("../finance-core.js");

function test(name, fn) {
  try { fn(); console.log(`PASS ${name}`); }
  catch (error) { console.error(`FAIL ${name}\n${error.stack}`); process.exitCode = 1; }
}

test("RN-02 clasifica micro-transacción repetida más de tres veces", () => {
  const result = Core.classifyExpense({ amount: 3500, frequency: "weekly-4", category: "Micro-compras" });
  assert.equal(result.isMicro, true); assert.equal(result.rule, "RN-02");
});

test("RN-02 no clasifica importe alto aunque sea frecuente", () => {
  const result = Core.classifyExpense({ amount: 30000, frequency: "weekly-5", category: "Micro-compras" });
  assert.equal(result.isMicro, false);
});

test("RN-03 clasifica suscripción mensual de entretenimiento", () => {
  const result = Core.classifyExpense({ amount: 7990, frequency: "monthly", category: "Entretenimiento" });
  assert.equal(result.isMicro, true); assert.equal(result.rule, "RN-03");
});

test("frecuencias calculan costo mensual y anual sin tratar único como recurrente", () => {
  assert.equal(Core.monthlyAmount(3500, "weekly-4"), 60667);
  assert.equal(Core.annualAmount(3500, "weekly-4"), 728000);
  assert.equal(Core.monthlyAmount(12000, "monthly"), 12000);
  assert.equal(Core.annualAmount(12000, "monthly"), 144000);
  assert.equal(Core.annualAmount(24500, "unique"), 24500);
});

test("simulador calcula sobre gasto hormiga y no sobre presupuesto", () => {
  const transactions = [
    { amount: 3500, frequency: "weekly-4", category: "Micro-compras" },
    { amount: 190000, frequency: "monthly", category: "Vivienda y servicios" }
  ];
  const savings = Core.savingsProjection(transactions, 50, 12);
  assert.equal(savings.baseMicroMonthly, 60667);
  assert.equal(savings.baseMicroAnnual, 728000);
  assert.equal(savings.monthly, 30333);
  assert.equal(savings.annual, 364000);
  assert.equal(savings.projected, 364000);
});

test("alertas usan 75% preventivo y 100% crítico", () => {
  assert.deepEqual(Core.budgetStatus(749, 1000).level, "controlled");
  assert.deepEqual(Core.budgetStatus(750, 1000).level, "warning");
  assert.deepEqual(Core.budgetStatus(1000, 1000).level, "critical");
});
