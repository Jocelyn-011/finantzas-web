(() => {
  "use strict";

  const Core = window.FinantzasCore;
  if (!Core) throw new Error("No se pudo cargar el motor financiero.");

  // Compatibilidad con sesiones que aún tengan una versión anterior del motor
  // financiero en caché. Evita que el panel de acceso quede bloqueado antes de
  // registrar sus controladores de formulario.
  if (!Core.normalizeAmount) {
    Core.normalizeAmount = (input) => {
      if (typeof input === "number") return Number.isFinite(input) ? Math.max(0, Math.round(input)) : 0;
      let raw = String(input ?? "").trim().replace(/\s/g, "");
      if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(raw)) raw = raw.replace(/\./g, "").replace(",", ".");
      else if (/^\d{1,3}(,\d{3})+$/.test(raw)) raw = raw.replace(/,/g, "");
      else raw = raw.replace(",", ".");
      const value = Number(raw);
      return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
    };
  }
  if (!Core.normalizeFrequency) {
    const fallbackFrequencies = {
      monthly: { label: "Mensual fijo", period: "monthly", occurrencesPerWeek: 12 / 52 },
      "weekly-1": { label: "1 vez/sem", period: "weekly", occurrencesPerWeek: 1 },
      "weekly-2": { label: "2 veces/sem", period: "weekly", occurrencesPerWeek: 2 },
      "weekly-3": { label: "3 veces/sem", period: "weekly", occurrencesPerWeek: 3 },
      "weekly-4": { label: "4 veces/sem", period: "weekly", occurrencesPerWeek: 4 },
      "weekly-5": { label: "5 veces/sem", period: "weekly", occurrencesPerWeek: 5 },
      unique: { label: "Único (este mes)", period: "unique", occurrencesPerWeek: 0 }
    };
    Core.normalizeFrequency = (input) => {
      if (fallbackFrequencies[input]) return { key: input, ...fallbackFrequencies[input] };
      const value = String(input || "").toLowerCase();
      if (value.includes("único") || value.includes("unico")) return { key: "unique", ...fallbackFrequencies.unique };
      if (value.includes("mensual")) return { key: "monthly", ...fallbackFrequencies.monthly };
      const match = value.match(/(\d+)\s*veces?\s*\/\s*sem/);
      const key = match ? `weekly-${Math.min(5, Math.max(1, Number(match[1])))}` : "monthly";
      return { key, ...fallbackFrequencies[key] };
    };
  }
  if (!Core.isValidAmount) Core.isValidAmount = (input) => Core.normalizeAmount(input) > 0;
  if (!Core.paymentLeakage) {
    Core.paymentLeakage = (transactions) => {
      const data = Core.totals(transactions);
      const totalByPayment = {};
      const microByPayment = {};
      data.transactions.forEach((item) => {
        const payment = item.payment || "Sin información";
        totalByPayment[payment] = (totalByPayment[payment] || 0) + item.monthlyAmount;
        if (item.micro) microByPayment[payment] = (microByPayment[payment] || 0) + item.monthlyAmount;
      });
      return Object.entries(microByPayment).map(([payment, amount]) => ({ payment, amount, microSharePct: Math.round((amount / Math.max(data.microMonthly, 1)) * 100), paymentLeakPct: Math.round((amount / Math.max(totalByPayment[payment], 1)) * 100) })).sort((a, b) => b.amount - a.amount);
    };
  }

  const currency = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });
  const initialState = {
    profile: { name: "Usuario", email: "usuario@email.com" },
    budget: 600000,
    accounts: [
      { id: "account-demo-1", institution: "BancoEstado", name: "Cuenta principal", lastFour: "4829", balance: 760000, updatedAt: "Actualizada hoy" },
      { id: "account-demo-2", institution: "Banco Santander", name: "Cuenta para gastos", lastFour: "1506", balance: 184000, updatedAt: "Actualizada hoy" }
    ],
    budgets: { Global: 600000, Vivienda: 400000, Alimentación: 280000, Transporte: 110000, "Micro-compras": 90000, Entretenimiento: 25000 },
    transactions: [{ id: "seed-1", name: "Prueba presupuesto", amount: 190000, category: "Vivienda y servicios", payment: "Débito", frequency: "monthly", createdAt: "16 nov 2026", source: "manual" }],
    savingsRate: 50,
    theme: "dark"
  };

  const clone = (value) => JSON.parse(JSON.stringify(value));
  const storageKey = (userId = authenticatedUser?.id) => userId ? `finantzas-state-${userId}` : "finantzas-state";

  function defaultState(userId = null) {
    const fallback = clone(initialState);
    if (userId) {
      fallback.profile = { name: "Usuario", email: "" };
      fallback.accounts = [];
      fallback.transactions = [];
    }
    return fallback;
  }

  function loadState(userId = null) {
    const fallback = defaultState(userId);
    try {
      const stored = JSON.parse(localStorage.getItem(storageKey(userId)) || "null");
      return stored ? { ...fallback, ...stored, profile: { ...fallback.profile, ...stored.profile }, budgets: { ...fallback.budgets, ...stored.budgets }, accounts: Array.isArray(stored.accounts) ? stored.accounts : fallback.accounts, transactions: Array.isArray(stored.transactions) ? stored.transactions : fallback.transactions } : fallback;
    } catch { return fallback; }
  }

  let state = loadState();
  state.transactions = (state.transactions || []).map((item) => ({ ...item, frequency: Core.normalizeFrequency(item.frequency).key }));
  let selectedFilter = "Todos";
  let supabaseClient = null;
  let authenticatedUser = null;

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
  const money = (amount) => currency.format(Math.max(0, Number(amount) || 0));
  const escapeHTML = (value) => String(value).replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#039;", '"': "&quot;" })[character]);
  const save = () => localStorage.setItem(storageKey(), JSON.stringify(state));
  const financialData = () => Core.totals(state.transactions);

  function toast(message) {
    const toastEl = $("#toast");
    toastEl.textContent = message;
    toastEl.classList.add("show");
    clearTimeout(toast.timeout);
    toast.timeout = setTimeout(() => toastEl.classList.remove("show"), 3600);
  }

  function budgetKey(category) {
    const name = String(category || "").toLowerCase();
    if (name.includes("vivienda")) return "Vivienda";
    if (name.includes("aliment")) return "Alimentación";
    if (name.includes("transporte")) return "Transporte";
    if (name.includes("micro")) return "Micro-compras";
    if (name.includes("entreten")) return "Entretenimiento";
    return category;
  }

  function groupBy(items, key) {
    return items.reduce((groups, item) => {
      const group = item[key] || "Sin información";
      groups[group] = (groups[group] || 0) + item.monthlyAmount;
      return groups;
    }, {});
  }

  function renderTransaction(transaction, compact = false) {
    const item = Core.enrichTransaction(transaction);
    return `<div class="transaction"><span class="transaction-icon">${item.micro ? "△" : "$"}</span><div class="transaction-main"><b>${escapeHTML(item.name)}</b><span>${escapeHTML(item.createdAt)} · ${escapeHTML(item.category)} · ${escapeHTML(item.payment)}</span>${compact ? "" : `<em class="tag ${item.micro ? "micro-tag" : ""}">${item.micro ? `${item.rule} · Hormiga` : "Esencial"}</em>`}</div><div class="transaction-amount">-${money(item.monthlyAmount)} CLP<small>${escapeHTML(item.frequencyLabel)} · ${money(item.annualAmount)} anual</small></div></div>`;
  }

  function renderTransactions() {
    const enriched = financialData().transactions;
    const visible = enriched.filter((item) => {
      if (selectedFilter === "Hormiga") return item.micro;
      if (selectedFilter === "Suscripciones") return item.rule === "RN-03";
      if (selectedFilter === "Débito") return item.payment === "Débito";
      return true;
    });
    $("#recentTransactions").innerHTML = enriched.slice(0, 3).map((item) => renderTransaction(item, true)).join("") || '<p class="empty-state">Aún no tienes movimientos.</p>';
    $("#transactionList").innerHTML = visible.map((item) => renderTransaction(item)).join("") || '<p class="empty-state">No hay transacciones en este filtro.</p>';
    $("#transactionCount").textContent = enriched.length;
  }

  function renderDashboard() {
    const data = financialData();
    const status = Core.budgetStatus(data.monthly, state.budget);
    $("#budgetTotal").innerHTML = `${money(state.budget)} <small>CLP</small>`;
    $("#spentTotal").textContent = `${money(data.monthly)} CLP`;
    $("#spentPercent").textContent = `${status.pct}%`;
    $("#budgetStatus").textContent = `${status.label} · ${status.pct}%`;
    $("#budgetProgress").style.width = `${Math.min(100, status.pct)}%`;
    $("#categoryCount").textContent = new Set(data.transactions.map((item) => item.category)).size;
    $("#microSpent").textContent = `${money(data.microMonthly)} CLP`;
    $("#microAlertSummary").textContent = data.microMonthly ? "RN-02 / RN-03 activos" : "Sin fuga detectada";
    $("#microAlertCount").textContent = `${data.transactions.filter((item) => item.micro).length} gastos detectados`;
    $$('[data-user-name]').forEach((element) => { element.textContent = state.profile.name; });
    $("#userEmail").textContent = state.profile.email;
    $("#profileBudget").textContent = `${money(state.budget)} CLP`;
    renderSavings(state.savingsRate);
  }

  function renderSavings(rate, months = Number($("#monthsRange").value)) {
    const safeRate = Math.min(100, Math.max(0, Number(rate) || 0));
    const safeMonths = Math.max(1, Number(months) || 1);
    state.savingsRate = safeRate;
    $("#reductionRange").value = safeRate;
    const projection = Core.savingsProjection(state.transactions, safeRate, safeMonths);
    const annualProjection = Core.savingsProjection(state.transactions, safeRate, 12);
    $("#previewRate").textContent = safeRate;
    $("#previewSavings").textContent = `${money(annualProjection.annual)} CLP`;
    $("#analysisSavings").textContent = `${money(annualProjection.annual)} CLP`;
    $("#projectionRate").textContent = safeRate;
    $("#monthlySavings").textContent = `${money(projection.monthly)} CLP`;
    $("#reductionValue").textContent = `${safeRate}%`;
    $("#monthsValue").textContent = `${safeMonths} meses`;
    $("#chartMonths").textContent = safeMonths;
    $("#projectionMonths").textContent = safeMonths;
    $("#annualSavings").textContent = `${money(projection.projected)} / ${money(annualProjection.annual)} CLP`;
    $$('[data-savings-segment]').forEach((control) => $$('button', control).forEach((button) => button.classList.toggle("selected", Number(button.dataset.rate) === safeRate)));
    save();
  }

  function renderDonut(id, valueId, legendId, grouped) {
    const entries = Object.entries(grouped).sort((a, b) => b[1] - a[1]);
    const total = entries.reduce((sum, [, value]) => sum + value, 0);
    const colors = ["#46b8ba", "#2ed4a1", "#76cff4", "#ff9e67", "#b391ff", "#eacd5c"];
    let cursor = 0;
    const segments = entries.map(([, amount], index) => { const size = total ? (amount / total) * 100 : 0; const segment = `${colors[index % colors.length]} ${cursor}% ${cursor + size}%`; cursor += size; return segment; });
    $(id).style.background = total ? `conic-gradient(${segments.join(",")})` : "conic-gradient(#1c515c 0 100%)";
    $(valueId).textContent = money(total);
    $(legendId).innerHTML = entries.map(([name, amount], index) => `<span><i style="background:${colors[index % colors.length]}"></i>${escapeHTML(name)} · ${money(amount)}</span>`).join("") || "<span>Sin movimientos</span>";
  }

  function renderSankey(transactions, data) {
    const svg = $("#sankeyChart");
    const categories = Object.entries(groupBy(transactions, "category")).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const max = Math.max(data.monthly, 1); const height = Math.max(250, categories.length * 43 + 65);
    svg.setAttribute("viewBox", `0 0 920 ${height}`);
    const node = (x, y, h, label, amount, color) => `<rect x="${x}" y="${y}" width="14" height="${Math.max(12, h)}" rx="5" fill="${color}"/><text x="${x + 21}" y="${y + 14}" fill="#effafa" font-size="12" font-family="Manrope">${escapeHTML(label)}</text><text x="${x + 21}" y="${y + 29}" fill="#b6c7cb" font-size="10" font-family="Manrope">${money(amount)}</text>`;
    const essentialY = 38; const microY = height - 105;
    let markup = `<text x="18" y="18" fill="#b6c7cb" font-size="11" font-family="Manrope">Gasto mensual</text>${node(18, 28, 155, "Total registrado", data.monthly, "#46b8ba")}${node(818, essentialY, 80, "Esencial", data.essentialMonthly, "#2ed4a1")}${node(818, microY, 58, "Hormiga", data.microMonthly, "#ff6240")}`;
    categories.forEach(([category, amount], index) => {
      const y = 35 + index * 43; const h = Math.max(12, (amount / max) * 80); const categoryItems = transactions.filter((item) => item.category === category); const micro = categoryItems.filter((item) => item.micro).reduce((sum, item) => sum + item.monthlyAmount, 0); const essential = amount - micro;
      const link = (toY, value, color) => value ? `<path d="M32 103 C240 ${103 + index * 5}, 470 ${toY + 28}, 818 ${toY + 28}" stroke="${color}" stroke-opacity=".35" stroke-width="${Math.max(3, (value / max) * 34)}" fill="none"/>` : "";
      markup += link(essentialY, essential, "#2ed4a1") + link(microY, micro, "#ff6240") + node(415, y, h, category, amount, "#76cff4");
    });
    svg.innerHTML = markup;
  }

  function renderBudgetCards(data) {
    const statuses = Object.entries(state.budgets).map(([name, limit]) => { const spent = name === "Global" ? data.monthly : data.transactions.filter((item) => budgetKey(item.category) === name).reduce((sum, item) => sum + item.monthlyAmount, 0); return { name, limit: Number(limit), spent, status: Core.budgetStatus(spent, Number(limit)) }; });
    $("#budgetCards").innerHTML = statuses.map(({ name, limit, spent, status }) => `<article class="card budget-card budget-${status.level}"><div class="budget-head"><b>${escapeHTML(name)}</b><b>${status.label} · ${status.pct}%</b></div><p>Gastado: ${money(spent)} / Límite: ${money(limit)} CLP</p><div class="progress"><span style="width:${Math.min(100, status.pct)}%"></span></div><div class="budget-input"><label>Límite mensual CLP<input type="number" min="0" value="${limit}" data-budget-input="${escapeHTML(name)}" /></label><button class="primary-button" data-save-budget="${escapeHTML(name)}">Guardar</button></div></article>`).join("");
  }

  function renderAnalytics() {
    const data = financialData(); const leakPercent = data.monthly ? Math.round((data.microMonthly / data.monthly) * 100) : 0;
    $("#analysisSpent").textContent = `${money(data.monthly)} CLP`; $("#flowIncome").textContent = `${money(data.monthly)} CLP`; $("#flowLeak").textContent = `${money(data.microMonthly)} CLP (${leakPercent}%)`; $("#flowEssential").textContent = `${money(data.essentialMonthly)} CLP (${100 - leakPercent}%)`;
    renderDonut("#categoryDonut", "#categoryDonutValue", "#categoryLegend", groupBy(data.transactions, "category"));
    renderDonut("#paymentDonut", "#paymentDonutValue", "#paymentLegend", groupBy(data.transactions, "payment"));
    const ranking = Core.paymentLeakage(data.transactions);
    $("#leakByPayment").innerHTML = ranking.length
      ? ranking.map(({ payment, amount, microSharePct, paymentLeakPct }) => {
        return `• ${escapeHTML(payment)}: ${microSharePct}% de los gastos hormiga (${money(amount)} CLP) · ${paymentLeakPct}% del gasto con este medio es hormiga.`;
      }).join("<br />")
      : "Sin gastos hormiga registrados.";
    renderSankey(data.transactions, data); renderBudgetCards(data);
  }

  function renderAccounts() {
    const accounts = Array.isArray(state.accounts) ? state.accounts : []; const total = accounts.reduce((sum, account) => sum + Number(account.balance || 0), 0);
    $("#totalAccountBalance").textContent = `${money(total)} CLP`; $("#accountCount").textContent = accounts.length; $("#accountSyncStatus").textContent = accounts.length ? "Datos actualizados hoy" : "Sin cuentas vinculadas";
    $("#accountsList").innerHTML = accounts.map((account) => `<article class="card account-card"><span class="account-brand">${escapeHTML(account.institution)}</span><h3>${escapeHTML(account.name)}</h3><strong>${money(account.balance)} <small>CLP</small></strong><span class="account-number">•••• ${escapeHTML(account.lastFour)}</span><footer><span>● ${escapeHTML(account.updatedAt || "Actualizada hoy")}</span><button data-disconnect-account="${account.id}">Desconectar</button></footer></article>`).join("") || '<article class="card empty-state">Aún no hay cuentas vinculadas. Usa “Vincular cuenta” para comenzar.</article>';
  }

  function updateRulePreview() {
    const rawAmount = $("#expenseAmount").value;
    if (!Core.isValidAmount(rawAmount)) {
      $("#monthlyImpact").textContent = "$0 CLP";
      $("#ruleTitle").textContent = "Clasificación automática";
      $("#ruleDescription").textContent = "Completa un monto válido para evaluar RN-02 y RN-03.";
      $("#rulePreview").classList.remove("detected");
      return;
    }
    const amount = Core.normalizeAmount(rawAmount); const frequency = $("#expenseFrequency").value; const category = $("#expenseCategory").value; const classification = Core.classifyExpense({ amount, frequency, category }); const monthly = Core.monthlyAmount(amount, frequency);
    $("#monthlyImpact").textContent = `${money(monthly)} CLP`; $("#ruleTitle").textContent = classification.isMicro ? `${classification.rule} · Gasto hormiga detectado` : "Gasto regular o esencial"; $("#ruleDescription").textContent = classification.reason; $("#rulePreview").classList.toggle("detected", classification.isMicro);
  }

  function updateProjection() {
    renderSavings(Number($("#reductionRange").value), Number($("#monthsRange").value));
  }

  let gatewayMode = "signin";
  const authRedirectUrl = () => `${window.location.origin}${window.location.pathname}`;
  const displayNameFromEmail = (email) => String(email || "Usuario").split("@")[0].replace(/[._-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());

  function setGatewayMode(mode) {
    gatewayMode = mode;
    const register = mode === "signup";
    $("#authGatewayTitle").textContent = register ? "Crea tu cuenta" : "Ingresa a finANTzas";
    $("#authGatewayCopy").textContent = register ? "Crea un espacio protegido para sincronizar tus movimientos entre dispositivos." : "Inicia sesión para revisar tu presupuesto, movimientos y alertas en un espacio protegido.";
    $("#gatewaySubmit").textContent = register ? "Crear cuenta" : "Iniciar sesión";
    $("#gatewaySwitch").textContent = register ? "¿Ya tienes cuenta? Iniciar sesión" : "¿No tienes cuenta? Crear cuenta";
    $("#gatewayPassword").autocomplete = register ? "new-password" : "current-password";
  }

  function setAccessMode() {
    document.body.classList.remove("auth-loading");
    document.body.classList.toggle("auth-required", !authenticatedUser);
  }

  function hydrateStateForUser(user) {
    state = loadState(user?.id || null);
    state.transactions = (state.transactions || []).map((item) => ({ ...item, frequency: Core.normalizeFrequency(item.frequency).key }));
    if (user) {
      state.profile.email = user.email || "";
      state.profile.name = displayNameFromEmail(user.email);
    }
  }

  function applyAuthenticatedUser(user) {
    const changedUser = (user?.id || null) !== (authenticatedUser?.id || null);
    authenticatedUser = user || null;
    if (changedUser) hydrateStateForUser(authenticatedUser);
    renderAll();
    setAccessMode();
    if (authenticatedUser) loadRemoteTransactions();
  }

  async function authenticate(email, password, mode) {
    if (!supabaseClient) return toast("La conexión segura aún no está disponible. Intenta nuevamente en unos segundos.");
    const normalizedEmail = String(email || "").trim();
    if (!normalizedEmail || !password) return toast("Ingresa correo y contraseña para continuar.");
    const result = mode === "signup"
      ? await supabaseClient.auth.signUp({ email: normalizedEmail, password, options: { emailRedirectTo: authRedirectUrl() } })
      : await supabaseClient.auth.signInWithPassword({ email: normalizedEmail, password });
    if (result.error) {
      if (mode === "signin") {
        $("#authGatewayStatus").textContent = "No fue posible iniciar sesión. Si aún no tienes una cuenta, selecciona «Crear cuenta».";
        return toast("No fue posible iniciar sesión. Puedes crear una cuenta si aún no estás registrada.");
      }
      $("#authGatewayStatus").textContent = `No fue posible crear la cuenta: ${result.error.message}`;
      return toast(`No fue posible crear la cuenta: ${result.error.message}`);
    }
    if (mode === "signup" && !result.data.session) {
      $("#authGatewayStatus").textContent = "Cuenta creada. Revisa tu correo para confirmar el acceso.";
      return toast("Cuenta creada. Revisa el correo de confirmación.");
    }
    toast(mode === "signup" ? "Cuenta creada e iniciada correctamente" : "Sesión iniciada correctamente");
  }

  function refreshAuthUI() {
    const status = $("#authStatus"); const badge = $("#authBadge");
    const gatewayStatus = $("#authGatewayStatus");
    if (!supabaseClient) { status.textContent = "Modo local: agrega URL y clave anon de Supabase para iniciar sesión y sincronizar datos entre dispositivos."; badge.textContent = "Sin configurar"; gatewayStatus.textContent = "No se pudo conectar con el servicio de autenticación."; return; }
    if (authenticatedUser) { status.textContent = `Sesión activa: ${authenticatedUser.email}. Tus movimientos se sincronizan respetando RLS.`; badge.textContent = "Conectado"; $("#authForm").hidden = true; return; }
    status.textContent = "Supabase configurado. Inicia sesión o crea una cuenta para sincronizar tus movimientos."; badge.textContent = "Sin sesión"; $("#authForm").hidden = false; gatewayStatus.textContent = gatewayMode === "signup" ? "Te enviaremos una confirmación al correo registrado." : "Ingresa con tu cuenta para acceder al panel.";
  }

  function renderAll() {
    document.body.classList.toggle("light", state.theme === "light"); $("#darkTheme").classList.toggle("selected", state.theme === "dark"); $("#lightTheme").classList.toggle("selected", state.theme === "light");
    renderTransactions(); renderDashboard(); renderAnalytics(); renderAccounts(); updateRulePreview(); updateProjection(); refreshAuthUI();
  }

  function navigate(view) { $$(".view").forEach((section) => section.classList.toggle("active", section.id === view)); $$(".bottom-nav button, .side-nav button").forEach((button) => button.classList.toggle("active", button.dataset.view === view)); window.scrollTo({ top: 0, behavior: "auto" }); }

  const isUuid = (value) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ""));

  function transactionPayload(transaction) {
    const item = Core.enrichTransaction(transaction);
    return {
      ...(isUuid(transaction.id) ? { id: transaction.id } : {}),
      user_id: authenticatedUser.id,
      description: item.name,
      amount: item.amount,
      category: item.category,
      payment_method: item.payment,
      frequency: item.frequency,
      occurrences_per_week: Core.normalizeFrequency(item.frequency).occurrencesPerWeek,
      monthly_amount: item.monthlyAmount,
      annual_amount: item.annualAmount,
      is_micro_expense: item.micro,
      rule_code: item.rule,
      classification_reason: item.classificationReason,
      source: item.source || "manual"
    };
  }

  function transactionFromRemote(item) {
    return {
      id: item.id,
      name: item.description,
      amount: Number(item.amount),
      category: item.category,
      payment: item.payment_method,
      frequency: item.frequency,
      createdAt: new Intl.DateTimeFormat("es-CL", { day: "2-digit", month: "short", year: "numeric" }).format(new Date(item.created_at)),
      source: item.source || "supabase"
    };
  }

  async function persistTransaction(transaction, { silent = false } = {}) {
    if (!supabaseClient || !authenticatedUser) {
      if (!silent) toast("No hay una sesión activa para guardar el gasto.");
      return false;
    }
    const { error } = await supabaseClient.from("transactions").upsert(transactionPayload(transaction), { onConflict: "id" });
    if (error) {
      console.error("No fue posible guardar la transacción en Supabase", error);
      if (!silent) toast(`No se guardó el gasto en Supabase: ${error.message}`);
      return false;
    }
    return true;
  }

  async function loadRemoteTransactions() {
    if (!supabaseClient || !authenticatedUser) return;
    const { data: initialRows, error: readError } = await supabaseClient.from("transactions").select("*").order("created_at", { ascending: false });
    if (readError) {
      console.error("No fue posible leer las transacciones desde Supabase", readError);
      toast(`No se pudieron sincronizar los movimientos: ${readError.message}`);
      return;
    }

    const remoteIds = new Set((initialRows || []).map((item) => item.id));
    const pendingLocal = (state.transactions || []).filter((item) => isUuid(item.id) && !remoteIds.has(item.id));
    if (pendingLocal.length) {
      const { error: migrationError } = await supabaseClient.from("transactions").upsert(pendingLocal.map(transactionPayload), { onConflict: "id" });
      if (migrationError) {
        console.error("No fue posible migrar los movimientos locales", migrationError);
        toast(`No se pudieron migrar ${pendingLocal.length} movimiento(s): ${migrationError.message}`);
        return;
      }
    }

    const { data: rows, error: finalReadError } = await supabaseClient.from("transactions").select("*").order("created_at", { ascending: false });
    if (finalReadError) {
      console.error("No fue posible confirmar la sincronización", finalReadError);
      toast(`No se pudo confirmar la sincronización: ${finalReadError.message}`);
      return;
    }

    state.transactions = (rows || []).map(transactionFromRemote);
    save();
    renderAll();
    if (pendingLocal.length && !finalReadError) toast(`${pendingLocal.length} movimiento(s) sincronizado(s) con Supabase`);
  }

  let supabaseInitialized = false;

  async function initializeSupabase() {
    if (!(window.supabase && window.FINANTZAS_SUPABASE_URL && window.FINANTZAS_SUPABASE_ANON_KEY)) { refreshAuthUI(); setAccessMode(); return; }
    if (supabaseInitialized) return;
    supabaseInitialized = true;
    supabaseClient = window.supabase.createClient(window.FINANTZAS_SUPABASE_URL, window.FINANTZAS_SUPABASE_ANON_KEY);
    try {
      const { data, error } = await supabaseClient.auth.getSession();
      if (error) throw error;
      applyAuthenticatedUser(data.session?.user || null);
    } catch (error) {
      console.error("No se pudo inicializar la sesión de Supabase", error);
      supabaseInitialized = false;
      supabaseClient = null;
      refreshAuthUI();
      setAccessMode();
      toast("No se pudo conectar con el acceso seguro. Intenta nuevamente.");
      return;
    }
    supabaseClient.auth.onAuthStateChange((_event, session) => applyAuthenticatedUser(session?.user || null));
  }

  let selectedNfcScenario = "coffee";

  function selectNfcScenario(kind) {
    selectedNfcScenario = kind;
    $$(".nfc-scenario").forEach((button) => {
      const selected = button.dataset.simulatedEvent === kind;
      button.classList.toggle("selected", selected);
      button.setAttribute("aria-pressed", String(selected));
    });
    $("#nfcReceipt").hidden = true;
    $("#nfcWallet").classList.remove("is-success", "is-processing");
    $("#apiStatus").textContent = "Listo para simular";
    $("#nfcPaymentState").textContent = "Acerca la tarjeta digital al terminal";
  }

  async function simulateApiEvent(kind) {
    const scenarios = {
      coffee: { name: "Compra NFC simulada: cafetería", amount: 3500, category: "Micro-compras", payment: "Billetera NFC simulada", frequency: "weekly-4", endpoint: "/api/v1/transactions/nfc-webhook" },
      subscription: { name: "Suscripción simulada: entretenimiento", amount: 7990, category: "Entretenimiento", payment: "API REST simulada", frequency: "monthly", endpoint: "/api/v1/transactions/webhook" },
      grocery: { name: "Compra simulada: supermercado", amount: 24500, category: "Alimentación", payment: "API REST simulada", frequency: "unique", endpoint: "/api/v1/transactions/webhook" }
    };
    const scenario = scenarios[kind]; if (!scenario) return;
    const wallet = $("#nfcWallet");
    const payButton = $("#simulateNfcPayment");
    wallet.classList.remove("is-success");
    wallet.classList.add("is-processing");
    payButton.disabled = true;
    $("#apiStatus").textContent = "Procesando…";
    $("#nfcPaymentState").textContent = "Procesando pago simulado…";
    await new Promise((resolve) => window.setTimeout(resolve, 950));
    const transaction = { id: crypto.randomUUID(), ...scenario, createdAt: new Intl.DateTimeFormat("es-CL", { day: "2-digit", month: "short", year: "numeric" }).format(new Date()), source: "api-nfc-simulated" }; const classified = Core.enrichTransaction(transaction);
    if (!await persistTransaction(transaction)) {
      wallet.classList.remove("is-processing");
      payButton.disabled = false;
      $("#apiStatus").textContent = "No sincronizado";
      $("#nfcPaymentState").textContent = "No se pudo guardar la simulación";
      return;
    }
    state.transactions.unshift(transaction); save(); renderAll();
    wallet.classList.remove("is-processing");
    wallet.classList.add("is-success");
    payButton.disabled = false;
    $("#apiStatus").textContent = "Pago simulado";
    $("#nfcPaymentState").textContent = "Pago simulado exitosamente";
    $("#receiptMerchant").textContent = transaction.name;
    $("#receiptAmount").textContent = `${money(transaction.amount)} CLP`;
    $("#receiptDate").textContent = transaction.createdAt;
    $("#receiptCategory").textContent = transaction.category;
    $("#receiptPayment").textContent = transaction.payment;
    $("#receiptClassification").textContent = classified.micro ? `${classified.rule} · Gasto hormiga` : "Gasto esencial / regular";
    $("#nfcReceipt").hidden = false;
    toast(`Evento simulado guardado: ${classified.rule || "gasto esencial"}`);
  }

  $$('[data-view]').forEach((button) => button.addEventListener("click", () => navigate(button.dataset.view)));
  $$('[data-savings-segment] button').forEach((button) => button.addEventListener("click", () => renderSavings(Number(button.dataset.rate), Number($("#monthsRange").value))));
  $("#transactionFilters").addEventListener("click", (event) => { const button = event.target.closest("button"); if (!button) return; selectedFilter = button.dataset.filter; $$("#transactionFilters button").forEach((filter) => filter.classList.toggle("selected", filter === button)); renderTransactions(); });
  ["#expenseAmount", "#expenseFrequency", "#expenseCategory"].forEach((selector) => { $(selector).addEventListener("input", updateRulePreview); $(selector).addEventListener("change", updateRulePreview); });
  $("#expenseForm").addEventListener("submit", async (event) => { event.preventDefault(); const rawAmount = $("#expenseAmount").value; if (!Core.isValidAmount(rawAmount)) { updateRulePreview(); return toast("Ingresa un monto válido mayor que $0."); } const transaction = { id: crypto.randomUUID(), name: $("#expenseName").value.trim(), amount: Core.normalizeAmount(rawAmount), category: $("#expenseCategory").value, payment: $("#expensePayment").value, frequency: $("#expenseFrequency").value, createdAt: new Intl.DateTimeFormat("es-CL", { day: "2-digit", month: "short", year: "numeric" }).format(new Date()), source: "manual" }; const result = Core.enrichTransaction(transaction); if (!await persistTransaction(transaction)) return; state.transactions.unshift(transaction); save(); event.target.reset(); updateRulePreview(); renderAll(); toast(result.micro ? `${result.rule}: gasto hormiga guardado y clasificado automáticamente` : "Gasto guardado en Supabase como esencial o regular"); });
  $("#showConnectAccount").addEventListener("click", () => { $("#connectAccountPanel").hidden = false; $("#accountName").focus(); });
  $("#hideConnectAccount").addEventListener("click", () => { $("#connectAccountPanel").hidden = true; });
  $("#accountForm").addEventListener("submit", (event) => { event.preventDefault(); state.accounts.unshift({ id: crypto.randomUUID(), institution: $("#accountInstitution").value, name: $("#accountName").value.trim(), lastFour: $("#accountLastFour").value.trim().padStart(4, "•"), balance: Number($("#accountBalance").value), updatedAt: "Actualizada recién" }); save(); renderAccounts(); event.target.reset(); $("#connectAccountPanel").hidden = true; toast("Cuenta agregada en modo demostración"); });
  $("#accountsList").addEventListener("click", (event) => { const button = event.target.closest("[data-disconnect-account]"); if (!button) return; state.accounts = state.accounts.filter((account) => account.id !== button.dataset.disconnectAccount); save(); renderAccounts(); toast("Cuenta desconectada de este panel"); });
  const syncMessage = () => { $("#accountSyncStatus").textContent = "Actualizado recién"; toast("Saldos actualizados en modo demostración"); };
  $("#syncAccounts").addEventListener("click", syncMessage); $("#refreshAccounts").addEventListener("click", syncMessage); $("#securityInfo").addEventListener("click", () => toast("Las conexiones reales requieren OAuth, consentimiento y un backend seguro."));
  $$(".nfc-scenario").forEach((button) => button.addEventListener("click", () => selectNfcScenario(button.dataset.simulatedEvent)));
  $("#simulateNfcPayment").addEventListener("click", () => simulateApiEvent(selectedNfcScenario));
  $("#reductionRange").addEventListener("input", updateProjection); $("#monthsRange").addEventListener("input", updateProjection);
  $("#budgetCards").addEventListener("click", (event) => { const button = event.target.closest("[data-save-budget]"); if (!button) return; const name = button.dataset.saveBudget; const input = $(`[data-budget-input="${name}"]`); state.budgets[name] = Number(input.value) || 0; if (name === "Global") state.budget = state.budgets[name]; save(); renderAll(); toast(`Presupuesto de ${name} guardado`); });
  $("#darkTheme").addEventListener("click", () => { state.theme = "dark"; save(); renderAll(); }); $("#lightTheme").addEventListener("click", () => { state.theme = "light"; save(); renderAll(); });
  $("#editProfileBtn").addEventListener("click", () => { const name = window.prompt("Nombre para tu cuenta:", state.profile.name); if (!name?.trim()) return; state.profile.name = name.trim(); save(); renderAll(); toast("Perfil actualizado"); });
  $("#signOutBtn").addEventListener("click", async () => { if (supabaseClient) await supabaseClient.auth.signOut(); toast("Sesión cerrada en este dispositivo"); });
  $("#notificationBtn").addEventListener("click", () => { const data = financialData(); const alerts = Object.entries(state.budgets).filter(([name, limit]) => { const amount = name === "Global" ? data.monthly : data.transactions.filter((item) => budgetKey(item.category) === name).reduce((sum, item) => sum + item.monthlyAmount, 0); return Core.budgetStatus(amount, limit).level !== "controlled"; }).length; toast(alerts ? `${alerts} alerta(s) de presupuesto activa(s).` : "Sin alertas presupuestarias activas."); });
  $("#authForm").addEventListener("submit", async (event) => { event.preventDefault(); await authenticate($("#authEmail").value, $("#authPassword").value, "signin"); });
  $("#signUpBtn").addEventListener("click", async () => { await authenticate($("#authEmail").value, $("#authPassword").value, "signup"); });
  $("#authGatewayForm").addEventListener("submit", async (event) => { event.preventDefault(); await authenticate($("#gatewayEmail").value, $("#gatewayPassword").value, gatewayMode); });
  $("#gatewaySwitch").addEventListener("click", () => { setGatewayMode(gatewayMode === "signin" ? "signup" : "signin"); refreshAuthUI(); });

  window.addEventListener("finantzas:supabase-ready", initializeSupabase);
  try {
    setGatewayMode("signin");
    renderAll();
    initializeSupabase();
  } catch (error) {
    console.error("No se pudo iniciar el panel", error);
    document.body.classList.remove("auth-loading");
    document.body.classList.add("auth-required");
    $("#authGatewayStatus").textContent = "No se pudo iniciar el acceso. Recarga la página e inténtalo nuevamente.";
  }
})();
