(function financeCoreFactory(root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  root.FinantzasCore = api;
})(typeof globalThis !== "undefined" ? globalThis : window, () => {
  "use strict";

  const WEEKS_PER_MONTH = 52 / 12;
  const MICRO_EXPENSE_LIMIT = 15000;

  const frequencyDefinitions = {
    monthly: { label: "Mensual fijo", period: "monthly", occurrencesPerWeek: 1 / WEEKS_PER_MONTH },
    "weekly-1": { label: "1 vez/sem", period: "weekly", occurrencesPerWeek: 1 },
    "weekly-2": { label: "2 veces/sem", period: "weekly", occurrencesPerWeek: 2 },
    "weekly-3": { label: "3 veces/sem", period: "weekly", occurrencesPerWeek: 3 },
    "weekly-4": { label: "4 veces/sem", period: "weekly", occurrencesPerWeek: 4 },
    "weekly-5": { label: "5 veces/sem", period: "weekly", occurrencesPerWeek: 5 },
    unique: { label: "Único (este mes)", period: "unique", occurrencesPerWeek: 0 }
  };

  // Los montos se ingresan en CLP sin decimales. Se aceptan separadores de miles
  // chilenos (por ejemplo, "7.190") para que la vista previa y el registro usen
  // exactamente el mismo valor.
  function normalizeAmount(input) {
    if (typeof input === "number") return Number.isFinite(input) ? Math.max(0, Math.round(input)) : 0;
    let raw = String(input ?? "").trim().replace(/\s/g, "");
    if (!raw) return 0;
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(raw)) raw = raw.replace(/\./g, "").replace(",", ".");
    else if (/^\d{1,3}(,\d{3})+$/.test(raw)) raw = raw.replace(/,/g, "");
    else raw = raw.replace(",", ".");
    const value = Number(raw);
    return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
  }

  function isValidAmount(input) {
    return normalizeAmount(input) > 0;
  }

  function normalizeFrequency(input) {
    if (frequencyDefinitions[input]) return { key: input, ...frequencyDefinitions[input] };
    const legacy = String(input || "").toLowerCase();
    if (legacy.includes("mensual")) return { key: "monthly", ...frequencyDefinitions.monthly };
    if (legacy.includes("único") || legacy.includes("unico")) return { key: "unique", ...frequencyDefinitions.unique };
    const match = legacy.match(/(\d+)\s*veces?\s*\/\s*sem/);
    if (match) {
      const key = `weekly-${Math.min(5, Math.max(1, Number(match[1])))}`;
      return { key, ...frequencyDefinitions[key] };
    }
    if (legacy.includes("semanal")) return { key: "weekly-1", ...frequencyDefinitions["weekly-1"] };
    return { key: "monthly", ...frequencyDefinitions.monthly };
  }

  function monthlyAmount(amount, frequency) {
    const value = normalizeAmount(amount);
    const meta = normalizeFrequency(frequency);
    if (meta.period === "weekly") return Math.round(value * meta.occurrencesPerWeek * WEEKS_PER_MONTH);
    return Math.round(value);
  }

  function annualAmount(amount, frequency) {
    const value = normalizeAmount(amount);
    const meta = normalizeFrequency(frequency);
    if (meta.period === "weekly") return Math.round(value * meta.occurrencesPerWeek * 52);
    if (meta.period === "unique") return Math.round(value);
    return Math.round(value * 12);
  }

  function classifyExpense({ amount, frequency, category }) {
    const value = normalizeAmount(amount);
    if (!value) {
      return { isMicro: false, rule: null, reason: "Completa un monto válido para evaluar RN-02 y RN-03." };
    }
    const meta = normalizeFrequency(frequency);
    const normalizedCategory = String(category || "").toLowerCase();
    const isEntertainmentSubscription = normalizedCategory.includes("entretenimiento") && meta.period === "monthly";
    if (isEntertainmentSubscription) {
      return { isMicro: true, rule: "RN-03", reason: "RN-03: Suscripción mensual de entretenimiento clasificada automáticamente como gasto hormiga." };
    }
    if (meta.period === "weekly" && meta.occurrencesPerWeek > 3 && value <= MICRO_EXPENSE_LIMIT) {
      return { isMicro: true, rule: "RN-02", reason: `RN-02: Micro-transacción de hasta $${MICRO_EXPENSE_LIMIT.toLocaleString("es-CL")} repetida más de 3 veces por semana.` };
    }
    return { isMicro: false, rule: null, reason: "Gasto regular o esencial: no cumple RN-02 ni RN-03." };
  }

  function enrichTransaction(transaction) {
    const frequency = normalizeFrequency(transaction.frequency || transaction.frequencyKey).key;
    const classification = classifyExpense({ amount: transaction.amount, frequency, category: transaction.category });
    return {
      ...transaction,
      frequency,
      frequencyLabel: normalizeFrequency(frequency).label,
      monthlyAmount: monthlyAmount(transaction.amount, frequency),
      annualAmount: annualAmount(transaction.amount, frequency),
      micro: classification.isMicro,
      rule: classification.rule,
      classificationReason: classification.reason
    };
  }

  function totals(transactions) {
    const normalized = (transactions || []).map(enrichTransaction);
    const monthly = normalized.reduce((sum, item) => sum + item.monthlyAmount, 0);
    const annual = normalized.reduce((sum, item) => sum + item.annualAmount, 0);
    const microMonthly = normalized.filter((item) => item.micro).reduce((sum, item) => sum + item.monthlyAmount, 0);
    const microAnnual = normalized.filter((item) => item.micro).reduce((sum, item) => sum + item.annualAmount, 0);
    return { transactions: normalized, monthly, annual, microMonthly, microAnnual, essentialMonthly: monthly - microMonthly };
  }

  function savingsProjection(transactions, rate, months = 12) {
    const data = totals(transactions);
    const safeRate = Math.min(100, Math.max(0, Number(rate) || 0));
    const safeMonths = Math.max(1, Number(months) || 1);
    const exactMonthly = (data.microAnnual / 12) * (safeRate / 100);
    const monthly = Math.round(exactMonthly);
    const annual = Math.round(data.microAnnual * (safeRate / 100));
    const projected = Math.round(exactMonthly * safeMonths);
    return { monthly, annual, projected, baseMicroMonthly: data.microMonthly, baseMicroAnnual: data.microAnnual, rate: safeRate, months: safeMonths };
  }

  function paymentLeakage(transactions) {
    const data = totals(transactions);
    const totalsByPayment = {};
    const microByPayment = {};
    data.transactions.forEach((item) => {
      const payment = item.payment || "Sin información";
      totalsByPayment[payment] = (totalsByPayment[payment] || 0) + item.monthlyAmount;
      if (item.micro) microByPayment[payment] = (microByPayment[payment] || 0) + item.monthlyAmount;
    });
    return Object.entries(microByPayment)
      .map(([payment, amount]) => ({
        payment,
        amount,
        microSharePct: Math.round((amount / Math.max(data.microMonthly, 1)) * 100),
        paymentLeakPct: Math.round((amount / Math.max(totalsByPayment[payment], 1)) * 100)
      }))
      .sort((a, b) => b.amount - a.amount);
  }

  function budgetStatus(spent, limit) {
    const rawPct = limit > 0 ? (Math.max(0, spent) / limit) * 100 : 0;
    const pct = Math.round(rawPct);
    if (rawPct >= 100) return { pct, level: "critical", label: "Límite alcanzado" };
    if (rawPct >= 75) return { pct, level: "warning", label: "Alerta preventiva" };
    return { pct, level: "controlled", label: "Controlado" };
  }

  return { WEEKS_PER_MONTH, MICRO_EXPENSE_LIMIT, frequencyDefinitions, normalizeAmount, isValidAmount, monthlyAmount, annualAmount, classifyExpense, enrichTransaction, totals, savingsProjection, paymentLeakage, budgetStatus };
});
