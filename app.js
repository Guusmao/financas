
import { createClient } from '@supabase/supabase-js';

const config = {
  categories: ["Salário", "Mercado", "Internet", "Moradia", "Educação", "Transporte", "Faculdade", "Seguro", "TIM", "Lazer", "Saúde", "Reserva", "Abastecimento", "Outros"],
  payments: ["PIX", "Débito", "Crédito", "Dinheiro", "Transferência"],
};

const seed = {
  entries: [
    { date: "2026-07-05", type: "Entrada", category: "Salário", description: "Salário Mensal", payment: "PIX", amount: 3000, paid: true, note: "" },
    { date: "2026-07-06", type: "Saída", category: "Mercado", description: "Assaí", payment: "Débito", amount: 350, paid: true, note: "" },
    { date: "2026-07-07", type: "Saída", category: "Internet", description: "Brisanet", payment: "PIX", amount: 60, paid: true, note: "" },
  ],
  bills: [
    { name: "Internet", category: "Moradia", amount: 60, dueDay: 10, recurrence: "Mensal", active: true },
    { name: "Faculdade", category: "Educação", amount: 356, dueDay: 5, recurrence: "Mensal", active: true },
    { name: "Seguro Carro", category: "Transporte", amount: 174, dueDay: 15, recurrence: "Mensal", active: true },
  ],
  goals: [
    { name: "Reserva de emergência", target: 1000, saved: 0 },
  ],
  reserve: [],
};

// Supabase Client Setup
const viteEnv = import.meta.env || {};
const runtimeConfig = window.__APP_CONFIG__ || {};

const supabaseUrl = viteEnv.VITE_SUPABASE_URL || runtimeConfig.SUPABASE_URL || "";
const supabaseAnonKey = viteEnv.VITE_SUPABASE_ANON_KEY || runtimeConfig.SUPABASE_ANON_KEY || "";
const isConfigured = supabaseUrl && supabaseAnonKey && supabaseUrl !== "your_supabase_project_url";

// Link de "Esqueci minha senha": o Supabase volta com #...type=recovery.
// Lido antes de criar o cliente, que limpa o endereço depois de ler o token.
let passwordRecoveryMode = /type=recovery/.test(window.location.hash);

let supabase = null;
if (isConfigured) {
  supabase = createClient(supabaseUrl, supabaseAnonKey);
}

// App State
let state = {
  entries: [],
  bills: [],
  goals: [],
  reserve: [],
  motorista: [],
};

let user = null;
let selectedMonth = new Date().toISOString().slice(0, 7); // "YYYY-MM"
let showOnlyUnpaidBills = false;
let editingBillId = null;
let editingEntryId = null;
let editingGoalId = null;
let editingReserveId = null;
let billsSortBy = "dueDay";
let billsSortDirection = "asc";
let historyChartInstance = null;
let comparisonChartInstance = null;

function money(value) {
  return Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}




function showToast(message, type = "success") {
  const container = document.querySelector("#toast-container");
  if (!container) return;
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.innerHTML = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}

function showModal(title, desc, confirmCallback, cancelCallback = null) {
  const modal = document.querySelector("#custom-modal");
  if (!modal) return;
  modal.querySelector("#modal-title").textContent = title;
  modal.querySelector("#modal-desc").textContent = desc;
  const confirmBtn = modal.querySelector("#modal-confirm");
  const cancelBtn = modal.querySelector("#modal-cancel");

  const close = () => modal.classList.add("hidden");

  confirmBtn.onclick = async () => {
    close();
    if (confirmCallback) await confirmCallback();
  };
  cancelBtn.onclick = () => {
    close();
    if (cancelCallback) cancelCallback();
  };

  modal.classList.remove("hidden");
}

function normalizeForComparison(text) {
  return String(text || "").trim().toLowerCase();
}

function findDuplicateEntry(entry, existingEntries) {
  return existingEntries.find(existing =>
    existing.date === entry.date &&
    existing.type === entry.type &&
    existing.category === entry.category &&
    normalizeForComparison(existing.description) === normalizeForComparison(entry.description) &&
    existing.amount === entry.amount
  );
}

function detectMonthlyDuplicates(month) {
  const entriesInMonth = state.entries.filter(e => e.date.startsWith(month));
  const duplicates = [];

  for (let i = 0; i < entriesInMonth.length; i++) {
    for (let j = i + 1; j < entriesInMonth.length; j++) {
      const a = entriesInMonth[i];
      const b = entriesInMonth[j];
      if (
        a.date === b.date &&
        a.type === b.type &&
        a.category === b.category &&
        normalizeForComparison(a.description) === normalizeForComparison(b.description) &&
        a.amount === b.amount
      ) {
        if (!duplicates.find(dup => dup.id === a.id)) duplicates.push(a);
        if (!duplicates.find(dup => dup.id === b.id)) duplicates.push(b);
      }
    }
  }

  return duplicates;
}


function dateLabel(date) {
  if (!date) return "";
  return new Date(`${date}T00:00:00`).toLocaleDateString("pt-BR");
}

function todayIso() {
  return new Date().toISOString().slice(0, 10);
}

function getDefaultDateForInput() {
  const today = todayIso();
  if (today.startsWith(selectedMonth)) {
    return today;
  }
  return `${selectedMonth}-01`;
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeTextInput(value, maxLength = 120) {
  return String(value || "")
    .trim()
    .slice(0, maxLength);
}

function normalizeAmount(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return 0;

  const sanitized = raw.replace(/\s/g, "").replace(/R\$/gi, "").replace(/[^\d,.-]/g, "");
  const lastComma = sanitized.lastIndexOf(",");
  const lastDot = sanitized.lastIndexOf(".");
  const sepIndex = Math.max(lastComma, lastDot);
  const hasBothSeparators = lastComma !== -1 && lastDot !== -1;

  let normalized = "";
  if (sepIndex > -1) {
    const decimalDigits = sanitized.slice(sepIndex + 1).replace(/\D/g, "").length;

    // Ex.: "1.234" ou "1,234" sem outra separação tende a ser milhar, não decimal.
    if (!hasBothSeparators && decimalDigits === 3) {
      normalized = sanitized.replace(/[^\d-]/g, "");
    } else {
      const intPart = sanitized.slice(0, sepIndex).replace(/\D/g, "");
      const decimalPart = sanitized.slice(sepIndex + 1).replace(/\D/g, "");
      normalized = `${intPart || "0"}.${decimalPart || "0"}`;
    }
  } else {
    normalized = sanitized.replace(/[^\d-]/g, "");
  }

  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return parsed;
}

function toFiniteNumber(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function yearMonth(value) {
  const text = String(value || "").trim();
  if (/^\d{4}-\d{2}/.test(text)) return text.slice(0, 7);

  // Fallback para formatos como dd/mm/yyyy.
  const brMatch = text.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (brMatch) return `${brMatch[3]}-${brMatch[2]}`;

  return "";
}

function encodeInstallmentRecurrence(totalInstallments, startMonth) {
  const total = Math.max(2, Math.min(Number(totalInstallments) || 2, 120));
  return `Parcelado|${total}|${startMonth}`;
}

function parseInstallmentRecurrence(recurrence) {
  if (!String(recurrence || "").startsWith("Parcelado|")) return null;
  const [, totalRaw, startMonthRaw] = String(recurrence).split("|");
  const total = Number(totalRaw);
  const startMonth = String(startMonthRaw || "").slice(0, 7);
  if (!Number.isFinite(total) || total < 2 || !/^\d{4}-\d{2}$/.test(startMonth)) return null;
  return { totalInstallments: Math.floor(total), startMonth };
}

function monthDiff(startMonth, targetMonth) {
  const [sy, sm] = startMonth.split("-").map(Number);
  const [ty, tm] = targetMonth.split("-").map(Number);
  return (ty - sy) * 12 + (tm - sm);
}

function installmentProgressForMonth(recurrence, month) {
  const installment = parseInstallmentRecurrence(recurrence);
  if (!installment) return null;

  const diff = monthDiff(installment.startMonth, month);
  const currentInstallment = diff + 1;
  if (currentInstallment < 1 || currentInstallment > installment.totalInstallments) {
    return {
      ...installment,
      currentInstallment,
      inRange: false,
      finished: currentInstallment > installment.totalInstallments,
    };
  }

  return {
    ...installment,
    currentInstallment,
    inRange: true,
    finished: false,
  };
}

function recurrenceLabel(recurrence, month) {
  const progress = installmentProgressForMonth(recurrence, month);
  if (!progress) return recurrence;
  if (progress.finished) return `Parcelado · concluída (${progress.totalInstallments}/${progress.totalInstallments})`;
  if (!progress.inRange) return `Parcelado · fora do período`;
  return `Parcelado · ${progress.currentInstallment}/${progress.totalInstallments}`;
}

function buildDueDateForMonth(month, dueDay) {
  const [year, monthNumber] = month.split("-").map(Number);
  const maxDay = new Date(year, monthNumber, 0).getDate();
  const day = Math.min(Math.max(Number(dueDay) || 1, 1), maxDay);
  return `${month}-${String(day).padStart(2, "0")}`;
}

// Parcelada só aparece nos meses das parcelas (nem antes, nem depois de concluída).
function billAppliesToMonth(bill, month) {
  const progress = installmentProgressForMonth(bill.recurrence, month);
  return !progress || progress.inRange;
}

function billDescriptionForMonth(bill, month) {
  const progress = installmentProgressForMonth(bill.recurrence, month);
  if (progress && progress.inRange) {
    return `${bill.name} (${progress.currentInstallment}/${progress.totalInstallments})`;
  }
  return bill.name;
}

function billEntryForMonth(bill, month) {
  const description = billDescriptionForMonth(bill, month);
  return state.entries.find((entry) => (
    entry.type === "Saída"
    && entry.date.startsWith(month)
    && entry.description === description
  )) || null;
}

// Valor da conta num mês: se o mês já tem lançamento dessa conta, vale o
// valor do lançamento (o que foi pago de fato). Assim, editar o valor da
// conta hoje não muda o que aparece nos meses anteriores.
function billAmountForMonth(bill, month) {
  const monthEntry = billEntryForMonth(bill, month);
  if (monthEntry && Number.isFinite(Number(monthEntry.amount))) return Number(monthEntry.amount);
  return Number(bill.amount) || 0;
}

function billStatusForMonth(bill, month) {
  const monthEntry = billEntryForMonth(bill, month);
  if (monthEntry?.paid) {
    return { key: "paid", label: "Pago", className: "ok" };
  }

  const dueDate = buildDueDateForMonth(month, bill.dueDay);
  if (dueDate < todayIso()) {
    return { key: "overdue", label: "Atrasada", className: "warn" };
  }

  return { key: "unpaid", label: "Não pago", className: "unpaid" };
}

function sortBills(bills) {
  const statusRank = { overdue: 0, unpaid: 1, paid: 2 };
  const direction = billsSortDirection === "desc" ? -1 : 1;

  return [...bills].sort((a, b) => {
    let comparison = 0;

    if (billsSortBy === "amount") {
      comparison = billAmountForMonth(a, selectedMonth) - billAmountForMonth(b, selectedMonth);
    } else if (billsSortBy === "name") {
      comparison = a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" });
    } else if (billsSortBy === "category") {
      comparison = a.category.localeCompare(b.category, "pt-BR", { sensitivity: "base" });
    } else if (billsSortBy === "status") {
      const aStatus = billStatusForMonth(a, selectedMonth);
      const bStatus = billStatusForMonth(b, selectedMonth);
      comparison = (statusRank[aStatus.key] ?? 99) - (statusRank[bStatus.key] ?? 99);
    } else {
      comparison = Number(a.dueDay) - Number(b.dueDay);
    }

    if (comparison === 0) {
      comparison = a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" });
    }

    return comparison * direction;
  });
}

function initBillsSortingControls() {
  const sortBySelect = document.querySelector("#billsSortBy");
  const directionSelect = document.querySelector("#billsSortDirection");
  if (!sortBySelect || !directionSelect) return;

  sortBySelect.value = billsSortBy;
  directionSelect.value = billsSortDirection;

  if (!sortBySelect.dataset.bound) {
    sortBySelect.addEventListener("change", (event) => {
      billsSortBy = event.target.value;
      renderBills();
    });
    sortBySelect.dataset.bound = "1";
  }

  if (!directionSelect.dataset.bound) {
    directionSelect.addEventListener("change", (event) => {
      billsSortDirection = event.target.value;
      renderBills();
    });
    directionSelect.dataset.bound = "1";
  }
}

let isSyncingInstallments = false;

async function ensureInstallmentsForMonth() {
  if (!supabase || !user || isSyncingInstallments) return;

  const pendingEntries = [];
  for (const bill of state.bills) {
    if (!bill.active) continue;
    const progress = installmentProgressForMonth(bill.recurrence, selectedMonth);
    if (!progress || !progress.inRange) continue;

    const description = `${bill.name} (${progress.currentInstallment}/${progress.totalInstallments})`;
    const exists = state.entries.some((entry) => (
      entry.type === "Saída"
      && entry.date.startsWith(selectedMonth)
      && entry.description === description
    ));
    if (exists) continue;

    pendingEntries.push({
      user_id: user.id,
      date: buildDueDateForMonth(selectedMonth, bill.dueDay),
      type: "Saída",
      category: bill.category,
      description,
      payment: "PIX",
      amount: Number(bill.amount),
      paid: false,
      note: "Parcela automática de conta fixa",
    });
  }

  if (!pendingEntries.length) return;

  isSyncingInstallments = true;
  try {
    // Confere no banco antes de gravar: outra carga em paralelo (ex.: login
    // disparando loadData duas vezes) pode já ter criado estas parcelas, e o
    // state.entries desta carga ainda não sabe disso. Era isso que duplicava
    // as parcelas na virada do mês.
    const monthStart = `${selectedMonth}-01`;
    const [year, month] = selectedMonth.split("-").map(Number);
    const nextMonth = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
    const { data: existing, error: existingError } = await supabase
      .from("entries")
      .select("*")
      .eq("type", "Saída")
      .gte("date", monthStart)
      .lt("date", nextMonth)
      .in("description", pendingEntries.map((entry) => entry.description));
    if (existingError) {
      console.error("Erro ao conferir parcelas existentes:", existingError);
      return;
    }

    const existingDescriptions = new Set((existing || []).map((entry) => entry.description));
    (existing || []).forEach((entry) => {
      if (!state.entries.some((item) => item.id === entry.id)) {
        state.entries.push({ ...entry, amount: Number(entry.amount) });
      }
    });

    const toInsert = pendingEntries.filter((entry) => !existingDescriptions.has(entry.description));
    if (!toInsert.length) return;

    const { data, error } = await supabase.from("entries").insert(toInsert).select();
    if (error) {
      console.error("Erro ao gerar parcelas automáticas:", error);
      return;
    }

    if (Array.isArray(data)) {
      state.entries.push(...data.map((entry) => ({ ...entry, amount: Number(entry.amount) })));
    }
  } finally {
    isSyncingInstallments = false;
  }
}


function fillSelect(select, options) {
  select.innerHTML = `<option value="" disabled selected>Selecione uma categoria</option>` +
    options.map((item) => `<option>${item}</option>`).join("");
}

function setupMoneyInputs() {
  const moneyInputs = document.querySelectorAll(
    'input[name="amount"], input[name="target"], input[name="saved"]'
  );

  moneyInputs.forEach((input) => {
    input.type = "text";
    input.setAttribute("inputmode", "decimal");
    input.removeAttribute("step");
    input.removeAttribute("min");
  });
}


function syncInstallmentsVisibility(contaForm) {
  if (!contaForm) return;
  const recurrenceSelect = contaForm.querySelector('select[name="recurrence"]');
  const installmentsInput = contaForm.querySelector('input[name="installments"]');
  if (!recurrenceSelect || !installmentsInput) return;

  const isInstallment = recurrenceSelect.value === "Parcelado";
  installmentsInput.hidden = !isInstallment;
  installmentsInput.required = isInstallment;
  installmentsInput.disabled = !isInstallment;
}

function initForms() {
  setupMoneyInputs();
  document.querySelectorAll('select[name="category"]').forEach((select) => fillSelect(select, config.categories));
  document.querySelectorAll('select[name="payment"]').forEach((select) => fillSelect(select, config.payments));
  document.querySelectorAll('input[type="date"]').forEach((input) => {
    input.value = getDefaultDateForInput();
  });

  const contaForm = document.querySelector("#contaForm");
  if (contaForm && !contaForm.dataset.installmentsBound) {
    const recurrenceSelect = contaForm.querySelector('select[name="recurrence"]');
    recurrenceSelect?.addEventListener("change", () => syncInstallmentsVisibility(contaForm));
    contaForm.dataset.installmentsBound = "1";
  }

  syncInstallmentsVisibility(contaForm);
}

function setBillFormMode(isEditing) {
  const submitBtn = document.querySelector("#contaForm button[type=\"submit\"]");
  if (submitBtn) {
    submitBtn.textContent = isEditing ? "Salvar edição" : "Adicionar";
  }
}

function resetBillForm() {
  editingBillId = null;
  const contaForm = document.querySelector("#contaForm");
  if (contaForm) {
    contaForm.reset();
  }
  setBillFormMode(false);
  initForms();
}

function setEntryFormMode(isEditing) {
  const submitBtn = document.querySelector("#lancamentoForm button[type=\"submit\"]");
  if (submitBtn) {
    submitBtn.textContent = isEditing ? "Salvar edição" : "Adicionar";
  }
}

function resetEntryForm() {
  editingEntryId = null;
  const lancamentoForm = document.querySelector("#lancamentoForm");
  if (lancamentoForm) {
    lancamentoForm.reset();
  }
  setEntryFormMode(false);
  initForms();
}


function setGoalFormMode(isEditing) {
  const submitBtn = document.querySelector("#metaForm button[type=\"submit\"]");
  if (submitBtn) {
    submitBtn.textContent = isEditing ? "Salvar edição" : "Adicionar";
  }
}

function resetGoalForm() {
  editingGoalId = null;
  const metaForm = document.querySelector("#metaForm");
  if (metaForm) {
    metaForm.reset();
  }
  setGoalFormMode(false);
  initForms();
}

function setReserveFormMode(isEditing) {
  const submitBtn = document.querySelector("#reservaForm button[type=\"submit\"]");
  if (submitBtn) {
    submitBtn.textContent = isEditing ? "Salvar edição" : "Adicionar";
  }
}

function resetReserveForm() {
  editingReserveId = null;
  const reservaForm = document.querySelector("#reservaForm");
  if (reservaForm) {
    reservaForm.reset();
  }
  setReserveFormMode(false);
  initForms();
}

function totals() {
  // Filtra lançamentos do mês selecionado
  const monthlyEntries = state.entries.filter((entry) => entry.paid && yearMonth(entry.date) === selectedMonth);
  const entradasLancamentos = monthlyEntries.filter((entry) => entry.type === "Entrada").reduce((sum, entry) => sum + toFiniteNumber(entry.amount), 0);
  const entradasMotorista = state.motorista
    .filter((registro) => yearMonth(registro.data) === selectedMonth)
    .reduce((sum, registro) => sum + toFiniteNumber(registro.uber) + toFiniteNumber(registro.noventa_nove), 0);
  const entradas = entradasLancamentos + entradasMotorista;
  const entradasDashboard = monthlyEntries.filter((entry) => entry.type === "Entrada" && !entry.hide_from_dashboard).reduce((sum, entry) => sum + toFiniteNumber(entry.amount), 0) + entradasMotorista;
  const saidas = monthlyEntries.filter((entry) => entry.type === "Saída" && !entry.is_internal_transfer).reduce((sum, entry) => sum + toFiniteNumber(entry.amount), 0);
  const saidasDashboard = monthlyEntries.filter((entry) => entry.type === "Saída" && !entry.hide_from_dashboard && !entry.is_internal_transfer).reduce((sum, entry) => sum + toFiniteNumber(entry.amount), 0);

  // Reserva do mês: lançamentos de Reserva + movimentos de reserva do mês.
  // Entrada guarda dinheiro na reserva (soma); Saída retira (subtrai).
  const reservaLancamentosMes = monthlyEntries.filter((entry) => entry.type === "Reserva").reduce((sum, entry) => sum + toFiniteNumber(entry.amount), 0);
  const reservaMovimentosMes = state.reserve.filter((item) => yearMonth(item.date) === selectedMonth).reduce((sum, item) => sum + (item.type === "Entrada" ? toFiniteNumber(item.amount) : -toFiniteNumber(item.amount)), 0);
  const reservaMes = reservaLancamentosMes + reservaMovimentosMes;

  // Reserva acumulada (todos os tempos)
  const allPaidEntries = state.entries.filter((entry) => entry.paid);
  const reservaLancamentosAcumulado = allPaidEntries.filter((entry) => entry.type === "Reserva").reduce((sum, entry) => sum + toFiniteNumber(entry.amount), 0);
  const reservaMovimentosAcumulado = state.reserve.reduce((sum, item) => sum + (item.type === "Entrada" ? toFiniteNumber(item.amount) : -toFiniteNumber(item.amount)), 0);
  const reservaAcumulada = reservaLancamentosAcumulado + reservaMovimentosAcumulado;

  return {
    entradas,
    entradasDashboard,
    saidas,
    saidasDashboard,
    reserva: reservaAcumulada,
    reservaMes,
    saldo: entradas - saidas - reservaMes
  };
}

function monthLabelShort(monthKey) {
  const monthNames = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
  const [year, month] = monthKey.split("-").map(Number);
  if (!Number.isFinite(year) || !Number.isFinite(month) || month < 1 || month > 12) return monthKey;
  return `${monthNames[month - 1]}/${year}`;
}

function getRecentMonths(baseMonth, count = 3) {
  const [year, month] = baseMonth.split("-").map(Number);
  if (!Number.isFinite(year) || !Number.isFinite(month)) return [];

  const months = [];
  for (let offset = count - 1; offset >= 0; offset--) {
    const date = new Date(year, month - 1 - offset, 1);
    months.push(`${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`);
  }
  return months;
}

function renderDuplicatesBanner() {
  const duplicates = detectMonthlyDuplicates(selectedMonth);
  const banner = document.querySelector("#duplicates-banner");
  if (!banner) return;

  if (duplicates.length > 0) {
    banner.style.display = "flex";
  } else {
    banner.style.display = "none";
  }
}

function renderDashboard() {
  const total = totals();
  document.querySelector("#totalReserva").textContent = money(total.reserva);
  document.querySelector("#todayLabel").textContent = new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long" });

  // Contas fixas pagas/pendentes baseadas apenas no mês selecionado
  const bills = state.bills.filter((bill) => bill.active && billAppliesToMonth(bill, selectedMonth));
  const toggleBtn = document.querySelector("#toggleUnpaidBills");
  if (toggleBtn) {
    toggleBtn.textContent = `Somente não pagas: ${showOnlyUnpaidBills ? "On" : "Off"}`;
    toggleBtn.classList.toggle("active", showOnlyUnpaidBills);
  }

  const billsWithStatus = bills.map((bill) => {
    const status = billStatusForMonth(bill, selectedMonth);
    return { bill, status };
  });

  const billsPaidCount = billsWithStatus.filter((item) => item.status.key === "paid").length;
  const billsOverdueCount = billsWithStatus.filter((item) => item.status.key === "overdue").length;

  const kpiBillsPaid = document.querySelector("#kpiBillsPaid");
  const kpiBillsOverdue = document.querySelector("#kpiBillsOverdue");
  if (kpiBillsPaid) kpiBillsPaid.textContent = String(billsPaidCount);
  // Levantamento geral: contas atrasadas de todos os meses até hoje
  const overdueAll = overdueBillsAllMonths();
  const overdueTotal = overdueAll.reduce((sum, item) => sum + item.amount, 0);
  if (kpiBillsOverdue) kpiBillsOverdue.textContent = String(overdueAll.length);
  const overdueInfo = document.querySelector("#kpiBillsOverdueInfo");
  if (overdueInfo) {
    overdueInfo.textContent = overdueAll.length
      ? `${money(overdueTotal)} no total · ${billsOverdueCount} neste mês`
      : "Nenhuma em aberto";
  }

  const visibleBills = showOnlyUnpaidBills ? billsWithStatus.filter((item) => item.status.key !== "paid") : billsWithStatus;
  document.querySelector("#contasStatus").textContent = `${visibleBills.length}/${bills.length}`;
  document.querySelector("#dashboardContas").innerHTML = visibleBills.map(({ bill, status }) => {
    const recurrenceText = recurrenceLabel(bill.recurrence, selectedMonth);
    return `<div class="list-row bill-clickable" data-bill-detail="${bill.id}" tabindex="0" title="Ver detalhes" aria-label="Ver detalhes de ${escapeHtml(bill.name)}">
      <div><strong>${escapeHtml(bill.name)}</strong><small>${escapeHtml(bill.category)} · vence dia ${bill.dueDay} · ${escapeHtml(recurrenceText)}</small></div>
      <div><span class="amount">${money(billAmountForMonth(bill, selectedMonth))}</span><span class="status ${status.className}">${status.label}</span></div>
    </div>`;
  }).join("") || emptyRow(showOnlyUnpaidBills ? "Nenhuma conta não paga" : "Nenhuma conta fixa");

  document.querySelector("#metasStatus").textContent = `${state.goals.length} metas`;
  document.querySelector("#dashboardMetas").innerHTML = state.goals.map(goalCard).join("") || emptyRow("Nenhuma meta cadastrada");

  document.querySelector("#dashboardReserva").textContent = money(total.reserva);
  // Últimos movimentos de todos os meses (o total guardado também é de todos os meses)
  const reserveAll = state.reserve.slice().sort((a, b) => a.date.localeCompare(b.date));
  document.querySelector("#reservaStatus").textContent = `${reserveAll.length} movimentos`;
  document.querySelector("#dashboardReservaMovimentos").innerHTML = reserveAll.slice(-4).reverse().map((item) => `<div class="list-row">
    <div><strong>${dateLabel(item.date)}</strong><small>${escapeHtml(item.note || item.type)}</small></div>
    <span class="amount">${item.type === "Saída" ? "-" : ""}${money(item.amount)}</span>
  </div>`).join("") || emptyRow("Sem movimentos");

}

// ==========================================================
// Contas atrasadas em geral (todos os meses)
// Mensal: do mês em que a conta foi cadastrada até o mês atual.
// Parcelado: só os meses das parcelas. Só leitura, não cria registros.
// ==========================================================
function billMonthsUntilNow(bill) {
  const currentMonth = todayIso().slice(0, 7);
  const installment = parseInstallmentRecurrence(bill.recurrence);
  let startMonth = installment
    ? installment.startMonth
    : String(bill.createdAt || "").slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(startMonth)) startMonth = currentMonth;

  const months = [];
  let [year, month] = startMonth.split("-").map(Number);
  // limite de segurança: no máximo 5 anos para trás
  for (let i = 0; i < 60; i += 1) {
    const value = `${year}-${String(month).padStart(2, "0")}`;
    if (value > currentMonth) break;
    months.push(value);
    month += 1;
    if (month > 12) { month = 1; year += 1; }
  }
  return months;
}

function overdueBillsAllMonths() {
  const list = [];
  state.bills.filter((bill) => bill.active).forEach((bill) => {
    billMonthsUntilNow(bill).forEach((month) => {
      const progress = installmentProgressForMonth(bill.recurrence, month);
      if (progress && !progress.inRange) return;
      const status = billStatusForMonth(bill, month);
      if (status.key !== "overdue") return;
      list.push({
        bill,
        month,
        dueDate: buildDueDateForMonth(month, bill.dueDay),
        description: billDescriptionForMonth(bill, month),
        amount: billAmountForMonth(bill, month),
      });
    });
  });
  return list.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
}

function monthLabel(month) {
  const [year, m] = month.split("-").map(Number);
  const label = new Date(year, m - 1, 1).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function openOverdueModal() {
  const modal = document.querySelector("#overdue-modal");
  if (!modal) return;
  const items = overdueBillsAllMonths();
  const total = items.reduce((sum, item) => sum + item.amount, 0);
  document.querySelector("#overdue-summary").textContent = items.length
    ? `${items.length} ${items.length === 1 ? "conta atrasada" : "contas atrasadas"}, somando ${money(total)}.`
    : "Nenhuma conta atrasada. Tudo em dia.";

  const byMonth = new Map();
  items.forEach((item) => {
    if (!byMonth.has(item.month)) byMonth.set(item.month, []);
    byMonth.get(item.month).push(item);
  });

  document.querySelector("#overdue-list").innerHTML = Array.from(byMonth.entries()).map(([month, monthItems]) => `
    <section class="overdue-month">
      <div class="overdue-month-head">
        <h4>${monthLabel(month)}</h4>
        <button class="mini-action" type="button" data-overdue-month="${month}">Abrir mês</button>
      </div>
      ${monthItems.map((item) => `<div class="list-row">
        <div><strong>${escapeHtml(item.description)}</strong><small>${escapeHtml(item.bill.category)} · venceu ${dateLabel(item.dueDate)}</small></div>
        <span class="amount">${money(item.amount)}</span>
      </div>`).join("")}
    </section>`).join("");

  modal.classList.remove("hidden");
  document.querySelector("#overdue-close")?.focus();
}

function closeOverdueModal() {
  document.querySelector("#overdue-modal")?.classList.add("hidden");
}

document.querySelector("#kpiOverdueCard")?.addEventListener("click", openOverdueModal);
document.querySelector("#kpiOverdueCard")?.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    openOverdueModal();
  }
});
// Cards do Dashboard que levam para a tela correspondente
document.querySelectorAll(".kpi-chip[data-go-tab]").forEach((card) => {
  const go = () => {
    switchTab(card.dataset.goTab);
    window.scrollTo({ top: 0 });
  };
  card.addEventListener("click", go);
  card.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      go();
    }
  });
});

document.querySelector("#overdue-close")?.addEventListener("click", closeOverdueModal);
document.querySelector("#overdue-modal")?.addEventListener("click", (event) => {
  if (event.target.id === "overdue-modal") closeOverdueModal();
  const monthBtn = event.target.closest("[data-overdue-month]");
  if (!monthBtn) return;
  // Usa o seletor de mês normal, igual a escolher o mês na mão
  const main = document.querySelector("#monthSelector");
  if (main) {
    const month = monthBtn.dataset.overdueMonth;
    if (!main.querySelector(`option[value="${month}"]`)) {
      main.insertAdjacentHTML("afterbegin", `<option value="${month}">${monthLabel(month)}</option>`);
    }
    main.value = month;
    main.dispatchEvent(new Event("change"));
  }
  closeOverdueModal();
  switchTab("contas");
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeOverdueModal();
});

// ==========================================================
// Detalhes de uma conta (abre ao clicar na conta)
// Parcelado: total, parcelas pagas, quantas faltam e quanto falta pagar.
// Mensal: valor por mês, quanto já foi pago e meses em aberto.
// Só leitura: não cria nem altera registros.
// ==========================================================
function addMonths(month, count) {
  let [year, m] = month.split("-").map(Number);
  m += count;
  year += Math.floor((m - 1) / 12);
  m = ((m - 1) % 12 + 12) % 12 + 1;
  return `${year}-${String(m).padStart(2, "0")}`;
}

function billDetailMonths(bill) {
  const installment = parseInstallmentRecurrence(bill.recurrence);
  if (installment) {
    return Array.from({ length: installment.totalInstallments }, (_, i) => addMonths(installment.startMonth, i));
  }
  return billMonthsUntilNow(bill);
}

function billDetailStat(label, value, extra = "") {
  return `<div class="bill-stat${extra}"><small>${label}</small><strong>${value}</strong></div>`;
}

function openBillDetail(billId) {
  const bill = state.bills.find((item) => item.id === billId);
  const modal = document.querySelector("#bill-detail-modal");
  if (!bill || !modal) return;

  const installment = parseInstallmentRecurrence(bill.recurrence);
  const currentMonth = todayIso().slice(0, 7);
  const rows = billDetailMonths(bill).map((month) => {
    const progress = installmentProgressForMonth(bill.recurrence, month);
    return {
      month,
      number: progress?.currentInstallment || null,
      amount: billAmountForMonth(bill, month),
      status: billStatusForMonth(bill, month),
      dueDate: buildDueDateForMonth(month, bill.dueDay),
    };
  });

  const paidRows = rows.filter((row) => row.status.key === "paid");
  const openRows = rows.filter((row) => row.status.key !== "paid");
  const overdueRows = rows.filter((row) => row.status.key === "overdue");
  const totalPaid = paidRows.reduce((sum, row) => sum + row.amount, 0);
  const totalOpen = openRows.reduce((sum, row) => sum + row.amount, 0);
  const totalOverdue = overdueRows.reduce((sum, row) => sum + row.amount, 0);

  document.querySelector("#bill-detail-title").textContent = bill.name;
  const sub = [bill.category, `vence dia ${bill.dueDay}`, installment ? "Parcelado" : bill.recurrence];
  if (!bill.active) sub.push("Inativa");
  document.querySelector("#bill-detail-sub").textContent = sub.join(" · ");

  let stats = "";
  let summary = "";
  if (installment) {
    const total = installment.totalInstallments;
    const grandTotal = rows.reduce((sum, row) => sum + row.amount, 0);
    const lastMonth = addMonths(installment.startMonth, total - 1);
    const nowProgress = installmentProgressForMonth(bill.recurrence, currentMonth);
    const percent = total ? Math.round((paidRows.length / total) * 100) : 0;
    let nowText;
    if (nowProgress?.inRange) nowText = `Este mês é a parcela ${nowProgress.currentInstallment} de ${total}.`;
    else if (nowProgress?.finished) nowText = `A última parcela foi em ${monthLabel(lastMonth).toLowerCase()}.`;
    else nowText = `A primeira parcela é em ${monthLabel(installment.startMonth).toLowerCase()}.`;

    summary = openRows.length
      ? `Faltam ${openRows.length} de ${total} parcelas (${money(totalOpen)}). ${nowText} Termina em ${monthLabel(lastMonth).toLowerCase()}.`
      : `Todas as ${total} parcelas estão pagas. Conta quitada.`;

    stats = [
      billDetailStat("Valor total", money(grandTotal)),
      billDetailStat("Valor da parcela", money(Number(bill.amount) || 0)),
      billDetailStat("Parcelas pagas", `${paidRows.length} de ${total}`),
      billDetailStat("Parcelas faltando", String(openRows.length), openRows.length ? " is-open" : ""),
      billDetailStat("Já pago", money(totalPaid)),
      billDetailStat("Falta pagar", money(totalOpen), totalOpen ? " is-open" : ""),
    ].join("") + `<div class="bill-progress"><div class="progress"><i style="width:${percent}%"></i></div><small>${percent}% pago</small></div>`;
  } else {
    const since = rows[0]?.month || currentMonth;
    summary = overdueRows.length
      ? `${overdueRows.length} ${overdueRows.length === 1 ? "mês em atraso" : "meses em atraso"}, somando ${money(totalOverdue)}.`
      : "Nenhum mês em atraso.";
    stats = [
      billDetailStat("Valor por mês", money(Number(bill.amount) || 0)),
      billDetailStat("Custo por ano", money((Number(bill.amount) || 0) * 12)),
      billDetailStat("Meses pagos", `${paidRows.length} de ${rows.length}`),
      billDetailStat("Já pago", money(totalPaid)),
      billDetailStat("Em atraso", money(totalOverdue), totalOverdue ? " is-open" : ""),
      billDetailStat("Desde", monthLabel(since)),
    ].join("");
  }

  const history = (installment ? rows : rows.slice().reverse()).map((row) => `<div class="list-row">
      <div><strong>${row.number ? `Parcela ${row.number} · ` : ""}${monthLabel(row.month)}</strong><small>vence ${dateLabel(row.dueDate)}</small></div>
      <div><span class="amount">${money(row.amount)}</span><span class="status ${row.status.className}">${row.status.label}</span></div>
    </div>`).join("") || emptyRow("Sem meses para mostrar");

  const payBox = billPayableRows(bill).length ? `
    <div class="bill-pay">
      <h4>Pagar um valor</h4>
      <p class="bill-pay-hint">Pagou mais que ${installment ? "a parcela" : "o mês"}? Coloque o valor: o app quita ${installment ? "a próxima parcela" : "o próximo mês"} em aberto e abate o que sobrar ${installment ? "da parcela seguinte" : "do mês seguinte"}.</p>
      <div class="bill-pay-row">
        <input id="bill-pay-amount" type="text" inputmode="decimal" placeholder="Ex.: 1.000,00" aria-label="Valor pago" autocomplete="off" />
        <button id="bill-pay-confirm" class="row-action pay" type="button" disabled>Pagar</button>
      </div>
      <p id="bill-pay-preview" class="bill-pay-preview" aria-live="polite"></p>
    </div>` : "";

  document.querySelector("#bill-detail-body").innerHTML = `
    <p class="bill-detail-summary">${escapeHtml(summary)}</p>
    <div class="bill-stats">${stats}</div>
    ${payBox}
    <div class="overdue-month-head"><h4>${installment ? "Parcelas" : "Meses"}</h4></div>
    ${history}`;

  modal.dataset.billId = bill.id;
  bindBillPayBox(bill);
  modal.classList.remove("hidden");
  document.querySelector("#bill-detail-close")?.focus();
}

// ==========================================================
// Pagar um valor diferente do da parcela/mês.
// Ex.: parcela de R$ 725, paga R$ 1.000 → a próxima parcela em aberto
// fica paga e os R$ 275 que sobram são abatidos da parcela seguinte,
// que passa a valer R$ 450 (continua em aberto).
// ==========================================================
function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

// Parcelas/meses ainda em aberto, na ordem em que vencem.
// Parcelado: todas as parcelas não pagas. Mensal: meses em aberto até
// hoje e mais 24 meses à frente (para poder adiantar).
function billPayableRows(bill) {
  const installment = parseInstallmentRecurrence(bill.recurrence);
  let months = billDetailMonths(bill);
  if (!installment) {
    const currentMonth = todayIso().slice(0, 7);
    const last = months[months.length - 1] || currentMonth;
    for (let i = 1; i <= 24; i += 1) months.push(addMonths(last, i));
  }
  return months
    .filter((month) => billStatusForMonth(bill, month).key !== "paid")
    .map((month) => {
      const progress = installmentProgressForMonth(bill.recurrence, month);
      return {
        month,
        number: progress?.currentInstallment || null,
        amount: roundMoney(billAmountForMonth(bill, month)),
      };
    })
    .filter((row) => row.amount > 0);
}

function planBillPayment(bill, value) {
  let remaining = roundMoney(value);
  const steps = [];
  for (const row of billPayableRows(bill)) {
    if (remaining <= 0) break;
    if (remaining >= row.amount) {
      steps.push({ ...row, action: "pay", used: row.amount });
      remaining = roundMoney(remaining - row.amount);
    } else {
      steps.push({ ...row, action: "reduce", used: remaining, newAmount: roundMoney(row.amount - remaining) });
      remaining = 0;
    }
  }
  return { steps, leftover: remaining };
}

function billRowLabel(row) {
  return row.number ? `parcela ${row.number}` : monthLabel(row.month).toLowerCase();
}

function describeBillPayment(plan) {
  const paid = plan.steps.filter((step) => step.action === "pay");
  const reduced = plan.steps.find((step) => step.action === "reduce");
  const parts = [];
  if (paid.length) {
    parts.push(`Quita ${paid.map((step) => `${billRowLabel(step)} (${money(step.amount)})`).join(", ")}.`);
  }
  if (reduced) {
    parts.push(`${paid.length ? "Abate" : "Abate só"} ${money(reduced.used)} ${reduced.number ? "da" : "de"} ${billRowLabel(reduced)}, que passa de ${money(reduced.amount)} para ${money(reduced.newAmount)}.`);
  }
  return parts.join(" ");
}

function bindBillPayBox(bill) {
  const input = document.querySelector("#bill-pay-amount");
  const button = document.querySelector("#bill-pay-confirm");
  const preview = document.querySelector("#bill-pay-preview");
  if (!input || !button || !preview) return;

  const update = () => {
    const value = normalizeAmount(input.value);
    preview.classList.remove("is-error");
    if (!value) {
      preview.textContent = "";
      button.disabled = true;
      return;
    }
    const plan = planBillPayment(bill, value);
    if (plan.leftover > 0) {
      const owed = roundMoney(value - plan.leftover);
      preview.textContent = `Esse valor passa do que falta pagar (${money(owed)}). Coloque até ${money(owed)}.`;
      preview.classList.add("is-error");
      button.disabled = true;
      return;
    }
    preview.textContent = describeBillPayment(plan);
    button.disabled = false;
  };

  input.addEventListener("input", update);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !button.disabled) button.click();
  });
  button.addEventListener("click", async () => {
    const value = normalizeAmount(input.value);
    const plan = planBillPayment(bill, value);
    if (!value || plan.leftover > 0 || !plan.steps.length) return;
    button.disabled = true;
    input.disabled = true;
    const ok = await applyBillPayment(bill, plan, value);
    input.disabled = false;
    if (!ok) {
      update();
      return;
    }
    showToast(`Pagamento de ${money(value)} registrado em ${escapeHtml(bill.name)}.`);
    render();
    openBillDetail(bill.id);
  });
}

async function applyBillPayment(bill, plan, value) {
  if (!supabase || !user) {
    alert("Configuração do Supabase necessária para registrar pagamento.");
    return false;
  }
  const note = `Pagamento de ${money(value)} em ${dateLabel(todayIso())}`;

  for (const step of plan.steps) {
    const existing = billEntryForMonth(bill, step.month);
    const isPay = step.action === "pay";
    const stepNote = isPay ? note : `Abatido ${money(step.used)} do pagamento de ${money(value)} em ${dateLabel(todayIso())}`;
    let result;
    if (existing) {
      const changes = isPay
        ? { paid: true, amount: step.amount, note: stepNote }
        : { amount: step.newAmount, note: stepNote };
      result = await supabase
        .from("entries")
        .update(changes)
        .eq("id", existing.id)
        .eq("user_id", user.id)
        .select()
        .single();
    } else {
      result = await supabase
        .from("entries")
        .insert({
          user_id: user.id,
          date: buildDueDateForMonth(step.month, bill.dueDay),
          type: "Saída",
          category: bill.category,
          description: billDescriptionForMonth(bill, step.month),
          payment: "PIX",
          amount: isPay ? step.amount : step.newAmount,
          paid: isPay,
          note: stepNote,
        })
        .select()
        .single();
    }

    if (result.error) {
      alert("Erro ao registrar pagamento: " + result.error.message);
      return false;
    }
    const saved = { ...result.data, amount: Number(result.data.amount) };
    if (existing) {
      state.entries = state.entries.map((entry) => entry.id === existing.id ? { ...entry, ...saved } : entry);
    } else {
      state.entries.push(saved);
    }
  }
  return true;
}

function closeBillDetail() {
  document.querySelector("#bill-detail-modal")?.classList.add("hidden");
}

document.querySelector("#bill-detail-close")?.addEventListener("click", closeBillDetail);
document.querySelector("#bill-detail-modal")?.addEventListener("click", (event) => {
  if (event.target.id === "bill-detail-modal") closeBillDetail();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeBillDetail();
});
document.body.addEventListener("click", (event) => {
  if (event.target.closest("button, a, input, select")) return;
  const card = event.target.closest("[data-bill-detail]");
  if (card) openBillDetail(card.dataset.billDetail);
});
document.body.addEventListener("keydown", (event) => {
  if (event.key !== "Enter" && event.key !== " ") return;
  const card = event.target.closest?.("[data-bill-detail]");
  if (!card || event.target !== card) return;
  event.preventDefault();
  openBillDetail(card.dataset.billDetail);
});

function emptyRow(text) {
  return `<div class="list-row"><div><strong>${text}</strong><small></small></div></div>`;
}

function goalCard(goal) {
  const target = Number(goal.target || 0);
  const saved = Number(goal.saved || 0);
  const percent = target ? Math.min((saved / target) * 100, 100) : 0;
  return `<div class="data-card">
    <div>
      <strong>${escapeHtml(goal.name)}</strong>
      <small>${money(saved)} de ${money(target)} · falta ${money(Math.max(target - saved, 0))}</small>
      <div class="progress"><i style="width:${percent}%"></i></div>
    </div>
    <div class="bill-actions">
      <button class="row-action neutral" data-edit-goal="${goal.id}" type="button">Editar</button>
      <button class="row-action" data-delete-goal="${goal.id}" type="button">Excluir</button>
    </div>
  </div>`;
}

// Seletor de mês da tela Contas Fixas: espelho do seletor do Dashboard.
// Não tem lógica própria; ao trocar, repassa para o #monthSelector, que
// continua sendo o único lugar que muda o mês e gera parcelas.
function syncBillsMonthSelector() {
  const main = document.querySelector("#monthSelector");
  const mirror = document.querySelector("#billsMonthSelector");
  if (!main || !mirror) return;
  if (mirror.options.length !== main.options.length) mirror.innerHTML = main.innerHTML;
  mirror.value = selectedMonth;
}

document.querySelector("#billsMonthSelector")?.addEventListener("change", (event) => {
  const main = document.querySelector("#monthSelector");
  if (!main || event.target.value === selectedMonth) return;
  main.value = event.target.value;
  main.dispatchEvent(new Event("change"));
});

function renderBills() {
  syncBillsMonthSelector();
  const orderedBills = sortBills(state.bills.filter((bill) => billAppliesToMonth(bill, selectedMonth)));
  document.querySelector("#contasList").innerHTML = orderedBills.map((bill) => {
    const status = billStatusForMonth(bill, selectedMonth);
    const paid = status.key === "paid";
    return `<div class="data-card bill-clickable" data-bill-detail="${bill.id}" tabindex="0" title="Ver detalhes" aria-label="Ver detalhes de ${escapeHtml(bill.name)}">
      <div>
        <strong>${escapeHtml(bill.name)}</strong>
        <small>${escapeHtml(bill.category)} · ${money(billAmountForMonth(bill, selectedMonth))} · dia ${bill.dueDay} · ${escapeHtml(recurrenceLabel(bill.recurrence, selectedMonth))} · ${bill.active ? "Ativa" : "Inativa"}</small>
      </div>
      <div class="bill-actions">
        <span class="status ${status.className}">${status.label}</span>
        <button class="row-action neutral" data-edit-bill="${bill.id}" type="button">Editar</button>
        <button class="row-action ${paid ? "neutral" : "pay"}" data-toggle-bill-paid="${bill.id}" type="button">${paid ? "Desmarcar" : "Marcar pago"}</button>
        <button class="row-action" data-delete-bill="${bill.id}" type="button">Excluir</button>
      </div>
    </div>`;
  }).join("");
}

// Goals and Reserve logic
function renderGoals() {
  document.querySelector("#metasList").innerHTML = state.goals.map(goalCard).join("");
}

function renderReserve() {
  // Mostra o histórico inteiro da reserva (com data), para bater com o
  // total do card, que soma todos os meses.
  const items = state.reserve.slice().sort((a, b) => b.date.localeCompare(a.date));
  const saldo = items.reduce((sum, item) => sum + (item.type === "Entrada" ? toFiniteNumber(item.amount) : -toFiniteNumber(item.amount)), 0);
  const rows = items.map((item) => `<tr>
    <td>${dateLabel(item.date)}</td>
    <td>${item.type === "Saída" ? "-" : ""}${money(item.amount)}</td>
    <td>${escapeHtml(item.type)}</td>
    <td>${escapeHtml(item.note || "")}</td>
    <td>
      <button class="row-action neutral" data-edit-reserve="${item.id}" type="button">Editar</button>
      <button class="row-action" data-delete-reserve="${item.id}" type="button">Excluir</button>
    </td>
  </tr>`).join("");
  document.querySelector("#reservaTable").innerHTML = rows
    ? rows + `<tr class="reserve-total-row"><td>Saldo</td><td>${money(saldo)}</td><td colspan="3"></td></tr>`
    : `<tr><td colspan="5">Nenhuma movimentação na reserva.</td></tr>`;
}

function switchTab(tabId) {
  const targetView = document.getElementById(tabId);
  if (!targetView) return;

  document.querySelectorAll(".nav-tab, .view").forEach((item) => item.classList.remove("active"));
  targetView.classList.add("active");
  const targetButton = document.querySelector(`.nav-tab[data-tab="${tabId}"]`);
  if (targetButton) targetButton.classList.add("active");
}

function render() {
  renderDuplicatesBanner();
  renderDashboard();
  renderBills();
  renderGoals();
  renderReserve();
}

function formData(form) {
  return Object.fromEntries(new FormData(form).entries());
}

// Database Loading
async function loadData() {
  if (!user || !supabase) return;
  try {
    const [
      entriesRes,
      billsRes,
      goalsRes,
      reserveRes,
      motoristaRes
    ] = await Promise.all([
      supabase.from("entries").select("*").order("date", { ascending: false }),
      supabase.from("bills").select("*").order("due_day", { ascending: true }),
      supabase.from("goals").select("*").order("name", { ascending: true }),
      supabase.from("reserve").select("*").order("date", { ascending: false }),
      supabase.from("motorista_registros").select("*").order("data", { ascending: false })
    ]);

    if (entriesRes.error) throw entriesRes.error;
    if (billsRes.error) throw billsRes.error;
    if (goalsRes.error) throw goalsRes.error;
    if (reserveRes.error) throw reserveRes.error;
    // A aba Motorista foi removida; os registros antigos só entram nas entradas dos meses passados.
    if (motoristaRes.error) console.warn("Registros de motorista indisponíveis:", motoristaRes.error);

    state.entries = (entriesRes.data || []).map(e => ({
      ...e,
      amount: Number(e.amount),
      fuel_value_remaining: Number(e.fuel_value_remaining || 0),
      fuel_closed: !!e.fuel_closed,
      hide_from_dashboard: !!e.hide_from_dashboard,
      is_internal_transfer: !!e.is_internal_transfer
    }));

    const openTanks = state.entries.filter(e => e.category === "Abastecimento" && !e.fuel_closed);
    if (openTanks.length > 1) {
      showToast(`⚠️ Atenção: encontrados ${openTanks.length} abastecimentos em aberto simultaneamente. Revise seus lançamentos.`, "warning");
    }

    state.bills = (billsRes.data || []).map(b => ({
      id: b.id,
      name: b.name,
      category: b.category,
      amount: Number(b.amount),
      dueDay: b.due_day,
      createdAt: b.created_at || null,
      recurrence: b.recurrence,
      active: b.active
    }));
    state.goals = (goalsRes.data || []).map(g => ({ ...g, target: Number(g.target), saved: Number(g.saved) }));
    state.reserve = (reserveRes.data || []).map(r => ({ ...r, amount: Number(r.amount) }));
    state.motorista = (motoristaRes.error ? [] : motoristaRes.data || []).map((item) => ({
      ...item,
      uber: Number(item.uber),
      noventa_nove: Number(item.noventa_nove),
      quilometragem: Number(item.quilometragem),
      preco_gasolina: Number(item.preco_gasolina),
      consumo_veiculo: Number(item.consumo_veiculo),
      tank_entry_id: item.tank_entry_id || null,
    }));

    await ensureInstallmentsForMonth();

    render();
  } catch (err) {
    console.error("Erro ao carregar dados:", err);
    alert("Erro ao carregar dados do Supabase. Verifique o console.");
  }
}

// Month Selector Initialization
function initMonthSelector() {
  const selector = document.querySelector("#monthSelector");
  if (!selector) return;

  const options = [];
  const currentDate = new Date();
  
  // Gera opções de 12 meses atrás a 12 meses no futuro
  for (let i = -12; i <= 12; i++) {
    const date = new Date(currentDate.getFullYear(), currentDate.getMonth() + i, 1);
    
    // Evita timezone shifts gerando a string localmente
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const value = `${year}-${month}`;
    
    const label = date.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
    const capitalizedLabel = label.charAt(0).toUpperCase() + label.slice(1);
    
    options.push({ value, label: capitalizedLabel });
  }

  selector.innerHTML = options.map(opt => `<option value="${opt.value}">${opt.label}</option>`).join("");
  selector.value = selectedMonth;

  selector.addEventListener("change", async (e) => {
    selectedMonth = e.target.value;
    updateMonthLabels();
    initForms(); // Atualiza data padrão dos formulários
    await ensureInstallmentsForMonth();
    render();
  });
}

function updateMonthLabels() {
  const sidebarMonth = document.querySelector("#sidebarMonth");
  const historyMonthLabel = document.querySelector("#historyMonthLabel");
  
  // Cria data segura localmente
  const [y, m] = selectedMonth.split("-").map(Number);
  const date = new Date(y, m - 1, 2);
  
  const label = date.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  const capitalizedLabel = label.charAt(0).toUpperCase() + label.slice(1);
  
  if (sidebarMonth) sidebarMonth.textContent = capitalizedLabel;
  if (historyMonthLabel) historyMonthLabel.textContent = capitalizedLabel.split(" de ")[0];
}

// Auth Management
async function checkAuth() {
  if (!supabase) return;
  const { data: { session } } = await supabase.auth.getSession();
  const authScreen = document.querySelector("#auth-screen");
  const appShell = document.querySelector(".app-shell");
  const authError = document.querySelector("#auth-error");

  if (session && passwordRecoveryMode) {
    // Entrou pelo link de recuperação: pede a nova senha antes de abrir o app
    user = session.user;
    authScreen.classList.remove("hidden");
    appShell.classList.add("hidden");
    showAuthPanel("newpass");
    return;
  }

  if (session) {
    user = session.user;
    authScreen.classList.add("hidden");
    appShell.classList.remove("hidden");
    authError.classList.add("hidden");
    
    // Inicializar o seletor de meses uma única vez
    if (!document.querySelector("#monthSelector").children.length) {
      initMonthSelector();
      updateMonthLabels();
    }

    await loadData();
  } else {
    user = null;
    authScreen.classList.remove("hidden");
    appShell.classList.add("hidden");
  }
}

// Navigation Tabs (inclui abas dinâmicas)
document.querySelector(".nav-tabs").addEventListener("click", (event) => {
  const button = event.target.closest(".nav-tab");
  if (!button) return;
  switchTab(button.dataset.tab);
});

document.querySelector(".topbar-brand")?.addEventListener("click", () => {
  switchTab("dashboard");
});

document.querySelector("#toggleUnpaidBills")?.addEventListener("click", () => {
  showOnlyUnpaidBills = !showOnlyUnpaidBills;
  renderDashboard();
});

// Authentication Setup
let isSignUpMode = false;
const authForm = document.querySelector("#auth-form");
const authEmail = document.querySelector("#auth-email");
const authPassword = document.querySelector("#auth-password");
const authSubmitBtn = document.querySelector("#auth-submit-btn");
const authToggleBtn = document.querySelector("#auth-toggle-btn");
const authSwitchText = document.querySelector("#auth-switch-text");
const authSubtitle = document.querySelector("#auth-subtitle");
const authError = document.querySelector("#auth-error");
const logoutBtn = document.querySelector("#logoutBtn");
const installAppBtn = document.querySelector("#installAppBtn");
const installAppTextBtn = document.querySelector("#installAppTextBtn");
const installButtons = [installAppBtn, installAppTextBtn].filter(Boolean);
const installBanner = document.querySelector("#install-banner");
const installBannerBtn = document.querySelector("#installBannerBtn");
const installBannerClose = document.querySelector("#installBannerClose");
let deferredInstallPrompt = null;
let installBannerDismissed = sessionStorage.getItem("installBannerDismissed") === "1";

function isIosDevice() {
  return /iPad|iPhone|iPod/.test(navigator.userAgent);
}

function isInStandaloneMode() {
  return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
}

function updateInstallButtonVisibility() {
  const canShowPrompt = !!deferredInstallPrompt;
  const canShowIosHint = isIosDevice() && !isInStandaloneMode();
  const canShowInstall = canShowPrompt || canShowIosHint;

  installButtons.forEach((button) => {
    button.classList.toggle("hidden", !canShowInstall);
  });

  if (installBanner) {
    installBanner.classList.toggle("hidden", !canShowInstall || installBannerDismissed);
  }
}

window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  updateInstallButtonVisibility();
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  updateInstallButtonVisibility();
});

const onInstallClick = async () => {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    updateInstallButtonVisibility();
    return;
  }

  if (isIosDevice() && !isInStandaloneMode()) {
    showToast("No Safari: toque em ↗ Compartilhar → 'Adicionar à Tela de Início'.", "info");
  }
};

installButtons.forEach((button) => {
  button.addEventListener("click", onInstallClick);
});

if (installBannerBtn) {
  installBannerBtn.addEventListener("click", onInstallClick);
}

if (installBannerClose) {
  installBannerClose.addEventListener("click", () => {
    installBannerDismissed = true;
    sessionStorage.setItem("installBannerDismissed", "1");
    if (installBanner) installBanner.classList.add("hidden");
  });
}

if (!isConfigured) {
  authError.innerHTML = `<strong>Configuração necessária!</strong><br>Use <code>.env</code> (Vite) ou <code>config.js</code> (Go Live) com URL e chave anon do Supabase. Veja <code>.env.example</code> e <code>config.example.js</code>.`;
  authError.classList.remove("hidden");
  authSubmitBtn.disabled = true;
}

authToggleBtn.addEventListener("click", () => {
  isSignUpMode = !isSignUpMode;
  authError.classList.add("hidden");
  document.querySelector("#auth-forgot-btn")?.classList.toggle("hidden", isSignUpMode);
  authForm.reset();
  if (isSignUpMode) {
    authSubtitle.textContent = "Crie uma conta para gerenciar suas finanças";
    authSubmitBtn.textContent = "Criar conta";
    authSwitchText.textContent = "Já tem uma conta?";
    authToggleBtn.textContent = "Entrar";
  } else {
    authSubtitle.textContent = "Entre na sua conta para sincronizar seus dados";
    authSubmitBtn.textContent = "Entrar";
    authSwitchText.textContent = "Ainda não tem conta?";
    authToggleBtn.textContent = "Criar conta";
  }
});

authForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabase) return;
  authError.classList.add("hidden");
  authSubmitBtn.disabled = true;
  
  const email = authEmail.value.trim();
  const password = authPassword.value;
  
  let result;
  if (isSignUpMode) {
    result = await supabase.auth.signUp({ email, password });
  } else {
    result = await supabase.auth.signInWithPassword({ email, password });
  }
  
  authSubmitBtn.disabled = false;
  
  if (result.error) {
    authError.textContent = result.error.message;
    authError.classList.remove("hidden");
  } else {
    if (isSignUpMode) {
      alert("Conta criada! Verifique seu e-mail para confirmação se necessário.");
      isSignUpMode = false;
      authSubtitle.textContent = "Entre na sua conta para sincronizar seus dados";
      authSubmitBtn.textContent = "Entrar";
      authSwitchText.textContent = "Ainda não tem conta?";
      authToggleBtn.textContent = "Criar conta";
      authForm.reset();
    } else {
      await checkAuth();
    }
  }
});

logoutBtn.addEventListener("click", async () => {
  if (supabase) {
    showModal("Sair da conta", "Tem certeza que deseja sair?", async () => {
      await supabase.auth.signOut();
      await checkAuth();
    });
  }
});


// Form Submissions
const lancamentoForm = document.querySelector("#lancamentoForm");
if (lancamentoForm) {
  lancamentoForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (!supabase || !user) return;

    const data = formData(event.currentTarget);

    if (!data.category || data.category === "") {
      showToast("Por favor, selecione uma categoria", "error");
      return;
    }

    const allowedTypes = ["Entrada", "Saída", "Reserva"];
    const type = allowedTypes.includes(data.type) ? data.type : "Saída";
    const category = config.categories.includes(data.category) ? data.category : "Outros";
    const payment = config.payments.includes(data.payment) ? data.payment : "PIX";
    const existingEntry = editingEntryId ? state.entries.find((item) => item.id === editingEntryId) : null;
    const isAbastecimento = category === "Abastecimento";
    const entry = {
      user_id: user.id,
      date: data.date,
      type,
      category,
      description: normalizeTextInput(data.description, 120),
      payment,
      amount: normalizeAmount(data.amount),
      paid: event.currentTarget.paid.checked,
      is_essential: event.currentTarget.isEssential?.checked || false,
      hide_from_dashboard: event.currentTarget.hideFromDashboard?.checked || false,
      note: existingEntry ? (existingEntry.note || "") : "",
    };

    // Só envia essas colunas quando fazem sentido, para não quebrar o insert
    // caso a migration supabase/migrations/add_fuel_columns.sql ainda não
    // tenha sido executada no banco (essas colunas precisam existir na tabela "entries").
    if (isAbastecimento || existingEntry) {
      const categoriaMudouPara = existingEntry && existingEntry.category !== "Abastecimento" && isAbastecimento;
      const categoriaMudouDe = existingEntry && existingEntry.category === "Abastecimento" && !isAbastecimento;

      if (categoriaMudouPara) {
        entry.fuel_value_remaining = normalizeAmount(data.amount);
        entry.fuel_closed = false;
      } else if (categoriaMudouDe) {
        entry.fuel_value_remaining = existingEntry.fuel_value_remaining;
        entry.fuel_closed = true;
      } else {
        entry.fuel_value_remaining = (isAbastecimento && !editingEntryId) ? normalizeAmount(data.amount) : (existingEntry ? existingEntry.fuel_value_remaining : null);
        entry.fuel_closed = existingEntry ? existingEntry.fuel_closed : false;
      }
    }

    if (!editingEntryId) {
      const duplicate = findDuplicateEntry(entry, state.entries);
      if (duplicate) {
        const modal = document.querySelector("#custom-modal");
        modal.querySelector("#modal-title").textContent = "Lançamento Duplicado";
        modal.querySelector("#modal-desc").textContent = `Já existe um lançamento idêntico em ${dateLabel(duplicate.date)}. Deseja salvar mesmo assim?`;
        const confirmBtn = modal.querySelector("#modal-confirm");
        const cancelBtn = modal.querySelector("#modal-cancel");

        confirmBtn.textContent = "Salvar mesmo assim";
        cancelBtn.textContent = "Cancelar";

        confirmBtn.onclick = async () => {
          modal.classList.add("hidden");
          await submitForm();
        };
        cancelBtn.onclick = () => {
          modal.classList.add("hidden");
        };

        modal.classList.remove("hidden");
        return;
      }
    }

    if (!editingEntryId && type === "Saída" && category === "Salário") {
      const modal = document.querySelector("#custom-modal");
      modal.querySelector("#modal-title").textContent = "Confirmar Categoria";
      modal.querySelector("#modal-desc").textContent = "Você marcou este gasto como categoria Salário — tem certeza?";
      const confirmBtn = modal.querySelector("#modal-confirm");
      const cancelBtn = modal.querySelector("#modal-cancel");

      confirmBtn.textContent = "Salvar mesmo assim";
      cancelBtn.textContent = "Corrigir categoria";

      confirmBtn.onclick = async () => {
        modal.classList.add("hidden");
        await submitForm();
      };
      cancelBtn.onclick = () => {
        modal.classList.add("hidden");
      };

      modal.classList.remove("hidden");
      return;
    }

    await submitForm();

    async function submitForm() {

    const submitBtn = event.currentTarget.querySelector('button[type="submit"]');
    submitBtn.disabled = true;

    const isNewAbastecimento = isAbastecimento && (!editingEntryId || (editingEntryId && existingEntry && existingEntry.category !== "Abastecimento"));

    if (isNewAbastecimento) {
      const openTank = state.entries.find(e => e.type === "Saída" && e.category === "Abastecimento" && !e.fuel_closed);
      if (openTank) {
        await supabase.from('entries').update({ fuel_closed: true }).eq('id', openTank.id);
      }
    }

    const query = editingEntryId
      ? supabase.from('entries').update(entry).eq('id', editingEntryId).eq('user_id', user.id).select().single()
      : supabase.from('entries').insert(entry).select().single();
    const { data: saved, error } = await query;
    submitBtn.disabled = false;

    if (error) {
      showToast(`Erro ao ${editingEntryId ? "atualizar" : "salvar"} lançamento: ` + error.message, "error");
      return;
    }


    if (saved) {
      const normalized = { ...saved, amount: Number(saved.amount) };
      state.entries = editingEntryId
        ? state.entries.map((item) => (item.id === normalized.id ? normalized : item))
        : [...state.entries, normalized];
      render();
    }

    // Uma Saída com Categoria "Reserva" representa dinheiro retirado da
    // reserva/poupança para pagar algo — debita automaticamente o saldo
    // guardado, lançando um movimento correspondente na aba Reserva.
    if (saved && !editingEntryId && category === "Reserva" && type === "Saída") {
      const reserveMovement = {
        user_id: user.id,
        date: entry.date,
        amount: entry.amount,
        type: "Saída",
        note: `Automático: ${entry.description}`,
      };
      const { error: reserveError } = await supabase.from('reserve').insert(reserveMovement);
      if (reserveError) {
        showToast("Lançamento salvo, mas não foi possível debitar da Reserva: " + reserveError.message, "error");
      } else {
        showToast(`${money(entry.amount)} debitado automaticamente da Reserva.`, "info");
      }
    }

    } // fim submitForm

    resetEntryForm();
  });
}

// O pagamento de cada mês é ligado à conta pela descrição do lançamento
// ("Nome" ou "Nome (n/N)"). Ao renomear a conta, os lançamentos antigos
// precisam receber o nome novo, senão os meses pagos voltam como atrasados.
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function renameBillEntries(previousBill, newName) {
  const installment = parseInstallmentRecurrence(previousBill.recurrence);
  const pattern = installment
    ? new RegExp(`^${escapeRegExp(previousBill.name)} \\((\\d+)/${installment.totalInstallments}\\)$`)
    : null;

  const changes = [];
  state.entries.forEach((entry) => {
    if (entry.type !== "Saída") return;
    if (pattern) {
      const match = entry.description.match(pattern);
      if (match) changes.push({ entry, description: `${newName} (${match[1]}/${installment.totalInstallments})` });
    } else if (entry.description === previousBill.name) {
      changes.push({ entry, description: newName });
    }
  });

  for (const change of changes) {
    const { error } = await supabase
      .from("entries")
      .update({ description: change.description })
      .eq("id", change.entry.id)
      .eq("user_id", user.id);
    if (error) {
      alert("A conta foi renomeada, mas um pagamento antigo não acompanhou o nome novo: " + error.message);
      continue;
    }
    change.entry.description = change.description;
  }
}

document.querySelector("#contaForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabase || !user) return;

  const data = formData(event.currentTarget);
  const recurrenceOptions = ["Mensal", "Anual", "Única"];
  const recurrence = data.recurrence === "Parcelado"
    ? encodeInstallmentRecurrence(Number(data.installments), selectedMonth)
    : (recurrenceOptions.includes(data.recurrence) ? data.recurrence : "Mensal");
  const bill = {
    user_id: user.id,
    name: normalizeTextInput(data.name, 80),
    category: config.categories.includes(data.category) ? data.category : "Outros",
    amount: normalizeAmount(data.amount),
    due_day: Number(data.dueDay),
    recurrence,
    active: event.currentTarget.active.checked,
  };
  
  const submitBtn = event.currentTarget.querySelector('button[type="submit"]');
  submitBtn.disabled = true;

  const previousBill = editingBillId
    ? state.bills.find((item) => item.id === editingBillId) || null
    : null;

  const query = editingBillId
    ? supabase.from('bills').update(bill).eq('id', editingBillId).eq('user_id', user.id).select().single()
    : supabase.from('bills').insert(bill).select().single();
  const { data: saved, error } = await query;
  submitBtn.disabled = false;

  if (error) {
    alert(`Erro ao ${editingBillId ? "atualizar" : "salvar"} conta: ` + error.message);
    return;
  }

  if (saved) {
    const normalized = {
      id: saved.id,
      name: saved.name,
      category: saved.category,
      amount: Number(saved.amount),
      dueDay: saved.due_day,
      recurrence: saved.recurrence,
      active: saved.active,
      createdAt: saved.created_at || previousBill?.createdAt || null,
    };
    if (previousBill && previousBill.name !== normalized.name) {
      await renameBillEntries(previousBill, normalized.name);
    }
    state.bills = editingBillId
      ? state.bills.map((item) => (item.id === normalized.id ? normalized : item))
      : [...state.bills, normalized];
    render();
  }

  resetBillForm();
});

document.querySelector("#metaForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabase || !user) return;

  const data = formData(event.currentTarget);
  const goal = {
    user_id: user.id,
    name: normalizeTextInput(data.name, 80),
    target: normalizeAmount(data.target),
    saved: normalizeAmount(data.saved)
  };

  const submitBtn = event.currentTarget.querySelector('button[type="submit"]');
  submitBtn.disabled = true;

  const query = editingGoalId
    ? supabase.from('goals').update(goal).eq('id', editingGoalId).eq('user_id', user.id).select().single()
    : supabase.from('goals').insert(goal).select().single();
  const { data: saved, error } = await query;
  submitBtn.disabled = false;

  if (error) {
    alert(`Erro ao ${editingGoalId ? "atualizar" : "salvar"} meta: ` + error.message);
    return;
  }

  if (saved) {
    const normalized = { ...saved, target: Number(saved.target), saved: Number(saved.saved) };
    state.goals = editingGoalId
      ? state.goals.map((item) => (item.id === normalized.id ? normalized : item))
      : [...state.goals, normalized];
    render();
  }

  resetGoalForm();
});

document.querySelector("#reservaForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabase || !user) return;

  const data = formData(event.currentTarget);
  const reserveType = data.type === "Saída" ? "Saída" : "Entrada";
  const reserve = {
    user_id: user.id,
    date: data.date,
    amount: normalizeAmount(data.amount),
    type: reserveType,
    note: normalizeTextInput(data.note, 240)
  };

  const submitBtn = event.currentTarget.querySelector('button[type="submit"]');
  submitBtn.disabled = true;

  const query = editingReserveId
    ? supabase.from('reserve').update(reserve).eq('id', editingReserveId).eq('user_id', user.id).select().single()
    : supabase.from('reserve').insert(reserve).select().single();
  const { data: saved, error } = await query;
  submitBtn.disabled = false;

  if (error) {
    alert(`Erro ao ${editingReserveId ? "atualizar" : "salvar"} reserva: ` + error.message);
    return;
  }

  if (saved) {
    const normalized = { ...saved, amount: Number(saved.amount) };
    state.reserve = editingReserveId
      ? state.reserve.map((item) => (item.id === normalized.id ? normalized : item))
      : [...state.reserve, normalized];
    render();
  }

  resetReserveForm();
});

// Delete Actions
document.body.addEventListener("click", async (event) => {
  const button = event.target.closest("button");
  if (!button || !user) return;

  const editBillId = button.dataset.editBill;
  if (editBillId) {
    const bill = state.bills.find((item) => item.id === editBillId);
    if (!bill) return;

    const contaForm = document.querySelector("#contaForm");
    if (!contaForm) return;

    editingBillId = bill.id;
    const recurrenceSelect = contaForm.querySelector('select[name="recurrence"]');
    const installmentsInput = contaForm.querySelector('input[name="installments"]');
    const installmentData = parseInstallmentRecurrence(bill.recurrence);

    contaForm.querySelector('input[name="name"]').value = bill.name;
    contaForm.querySelector('select[name="category"]').value = bill.category;
    contaForm.querySelector('input[name="amount"]').value = String(bill.amount);
    contaForm.querySelector('input[name="dueDay"]').value = String(bill.dueDay);
    recurrenceSelect.value = installmentData ? "Parcelado" : bill.recurrence;
    installmentsInput.value = String(installmentData?.totalInstallments || 12);
    contaForm.querySelector('input[name="active"]').checked = !!bill.active;

    recurrenceSelect.dispatchEvent(new Event("change"));
    setBillFormMode(true);
    switchTab("contas");
    contaForm.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }

  const editEntryId = button.dataset.editEntry;
  if (editEntryId) {
    const entry = state.entries.find((item) => item.id === editEntryId);
    if (!entry) return;

    const lancamentoForm = document.querySelector("#lancamentoForm");
    if (!lancamentoForm) return;

    editingEntryId = entry.id;
    lancamentoForm.querySelector('input[name="date"]').value = entry.date;
    lancamentoForm.querySelector('select[name="type"]').value = entry.type;
    lancamentoForm.querySelector('select[name="category"]').value = entry.category;
    lancamentoForm.querySelector('input[name="description"]').value = entry.description;
    lancamentoForm.querySelector('select[name="payment"]').value = entry.payment;
    lancamentoForm.querySelector('input[name="amount"]').value = String(entry.amount);
    lancamentoForm.querySelector('input[name="paid"]').checked = !!entry.paid;
    if (lancamentoForm.querySelector('input[name="isEssential"]')) {
      lancamentoForm.querySelector('input[name="isEssential"]').checked = !!entry.is_essential;
    }


    setEntryFormMode(true);
    switchTab("lancamentos");
    lancamentoForm.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }

  const editGoalId = button.dataset.editGoal;
  if (editGoalId) {
    const goal = state.goals.find((item) => item.id === editGoalId);
    if (!goal) return;

    const metaForm = document.querySelector("#metaForm");
    if (!metaForm) return;

    editingGoalId = goal.id;
    metaForm.querySelector('input[name="name"]').value = goal.name;
    metaForm.querySelector('input[name="target"]').value = String(goal.target);
    metaForm.querySelector('input[name="saved"]').value = String(goal.saved);

    setGoalFormMode(true);
    switchTab("metas");
    metaForm.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }

  const editReserveId = button.dataset.editReserve;
  if (editReserveId) {
    const item = state.reserve.find((entry) => entry.id === editReserveId);
    if (!item) return;

    const reservaForm = document.querySelector("#reservaForm");
    if (!reservaForm) return;

    editingReserveId = item.id;
    reservaForm.querySelector('input[name="date"]').value = item.date;
    reservaForm.querySelector('input[name="amount"]').value = String(item.amount);
    reservaForm.querySelector('select[name="type"]').value = item.type;
    reservaForm.querySelector('input[name="note"]').value = item.note || "";

    setReserveFormMode(true);
    switchTab("reserva");
    reservaForm.scrollIntoView({ behavior: "smooth", block: "start" });
    return;
  }

  const toggleBillPaidId = button.dataset.toggleBillPaid;
  if (toggleBillPaidId) {
    if (!supabase) {
      alert("Configuração do Supabase necessária para marcar pagamento.");
      return;
    }

    const bill = state.bills.find((item) => item.id === toggleBillPaidId);
    if (!bill) return;

    const existingEntry = billEntryForMonth(bill, selectedMonth);
    button.disabled = true;

    if (existingEntry) {
      const { data, error } = await supabase
        .from("entries")
        .update({ paid: !existingEntry.paid })
        .eq("id", existingEntry.id)
        .select()
        .single();

      if (error) {
        alert("Erro ao atualizar pagamento: " + error.message);
        button.disabled = false;
        return;
      }

      state.entries = state.entries.map((entry) => entry.id === existingEntry.id ? { ...entry, ...data, amount: Number(data.amount) } : entry);
    } else {
      const newEntry = {
        user_id: user.id,
        date: buildDueDateForMonth(selectedMonth, bill.dueDay),
        type: "Saída",
        category: bill.category,
        description: billDescriptionForMonth(bill, selectedMonth),
        payment: "PIX",
        amount: Number(bill.amount),
        paid: true,
        note: "Pagamento manual de conta fixa",
      };

      const { data, error } = await supabase
        .from("entries")
        .insert(newEntry)
        .select()
        .single();

      if (error) {
        alert("Erro ao registrar pagamento: " + error.message);
        button.disabled = false;
        return;
      }

      state.entries.push({ ...data, amount: Number(data.amount) });
    }

    button.disabled = false;
    render();
    return;
  }

  if (!supabase) return;
  
  const maps = [
    { key: "deleteEntry", table: "entries", stateKey: "entries" },
    { key: "deleteBill", table: "bills", stateKey: "bills" },
    { key: "deleteGoal", table: "goals", stateKey: "goals" },
    { key: "deleteReserve", table: "reserve", stateKey: "reserve" },
  ];
  
  for (const map of maps) {
    const id = button.dataset[map.key];
    if (id) {
      showModal("Confirmar exclusão", "Tem certeza que deseja excluir este item?", async () => {
        button.disabled = true;

        const { error } = await supabase.from(map.table).delete().eq('id', id);
        if (!error) {
          if (map.key === "deleteBill" && id === editingBillId) resetBillForm();
          if (map.key === "deleteEntry" && id === editingEntryId) resetEntryForm();
          if (map.key === "deleteGoal" && id === editingGoalId) resetGoalForm();
          if (map.key === "deleteReserve" && id === editingReserveId) resetReserveForm();
          state[map.stateKey] = state[map.stateKey].filter((item) => item.id !== id);
          render();
          showToast("Item excluído com sucesso!");
        } else {
          showToast("Erro ao excluir: " + error.message, "error");
          button.disabled = false;
        }
      });
    }
  }
});

// Data Export / Import
document.querySelector("#exportPDF")?.addEventListener("click", () => {
  if (typeof window.jspdf === "undefined") {
    showToast("Biblioteca jsPDF não carregada.", "error");
    return;
  }
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();
  const monthLabel = new Date(`${selectedMonth}-01T00:00:00`).toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  const brand = [18, 48, 71];
  const light = [244, 247, 250];

  const addSectionTitle = (text, y) => {
    doc.setFontSize(13);
    doc.setTextColor(...brand);
    doc.setFont(undefined, "bold");
    doc.text(text, 14, y);
    doc.setFont(undefined, "normal");
    return y;
  };

  const tableEndY = () => doc.lastAutoTable ? doc.lastAutoTable.finalY : 60;

  // Cabeçalho
  doc.setFontSize(19);
  doc.setTextColor(...brand);
  doc.setFont(undefined, "bold");
  doc.text("Relatório Financeiro", 14, 20);
  doc.setFont(undefined, "normal");
  doc.setFontSize(11);
  doc.setTextColor(90, 90, 90);
  doc.text(`Período de referência: ${monthLabel}`, 14, 28);
  doc.text(`Gerado em: ${new Date().toLocaleString("pt-BR")}`, 14, 34);

  // Resumo do mês
  const t = totals();
  addSectionTitle("Resumo do Mês", 46);
  doc.autoTable({
    startY: 50,
    theme: "grid",
    styles: { fontSize: 10, textColor: [40, 40, 40] },
    headStyles: { fillColor: brand, textColor: 255 },
    head: [["Entradas", "Saídas", "Reserva (Mês)", "Saldo"]],
    body: [[money(t.entradas), money(t.saidas), money(t.reservaMes), money(t.saldo)]],
  });

  // Outras Movimentações do mês
  const monthEntries = state.entries
    .filter((entry) => entry.date.startsWith(selectedMonth))
    .sort((a, b) => a.date.localeCompare(b.date));
  addSectionTitle("Outras Movimentações", tableEndY() + 12);
  doc.autoTable({
    startY: tableEndY() + 16,
    theme: "striped",
    styles: { fontSize: 9 },
    headStyles: { fillColor: brand, textColor: 255 },
    alternateRowStyles: { fillColor: light },
    head: [["Data", "Tipo", "Categoria", "Descrição", "Forma", "Valor", "Pago"]],
    body: monthEntries.length
      ? monthEntries.map((entry) => [
          dateLabel(entry.date),
          entry.type,
          entry.category,
          entry.description || "-",
          entry.payment,
          money(entry.amount),
          entry.paid ? "Sim" : "Não",
        ])
      : [["Nenhum lançamento neste mês", "", "", "", "", "", ""]],
  });

  // Contas Fixas
  const activeBills = state.bills.filter((bill) => bill.active && billAppliesToMonth(bill, selectedMonth));
  addSectionTitle("Contas Fixas", tableEndY() + 12);
  doc.autoTable({
    startY: tableEndY() + 16,
    theme: "striped",
    styles: { fontSize: 9 },
    headStyles: { fillColor: brand, textColor: 255 },
    alternateRowStyles: { fillColor: light },
    head: [["Nome", "Categoria", "Valor", "Vencimento", "Recorrência", "Status"]],
    body: activeBills.length
      ? activeBills.map((bill) => {
          const status = billStatusForMonth(bill, selectedMonth);
          return [
            bill.name,
            bill.category,
            money(billAmountForMonth(bill, selectedMonth)),
            `Dia ${bill.dueDay}`,
            recurrenceLabel(bill.recurrence, selectedMonth),
            status.label,
          ];
        })
      : [["Nenhuma conta fixa ativa", "", "", "", "", ""]],
  });

  // Metas
  addSectionTitle("Metas", tableEndY() + 12);
  doc.autoTable({
    startY: tableEndY() + 16,
    theme: "striped",
    styles: { fontSize: 9 },
    headStyles: { fillColor: brand, textColor: 255 },
    alternateRowStyles: { fillColor: light },
    head: [["Meta", "Objetivo", "Guardado", "Progresso"]],
    body: state.goals.length
      ? state.goals.map((goal) => [
          goal.name,
          money(goal.target),
          money(goal.saved),
          `${goal.target > 0 ? Math.min(100, Math.round((goal.saved / goal.target) * 100)) : 0}%`,
        ])
      : [["Nenhuma meta cadastrada", "", "", ""]],
  });

  // Reserva
  const monthReserve = state.reserve
    .filter((item) => item.date.startsWith(selectedMonth))
    .sort((a, b) => a.date.localeCompare(b.date));
  addSectionTitle(`Reserva (Saldo acumulado: ${money(t.reservaAcumulada)})`, tableEndY() + 12);
  doc.autoTable({
    startY: tableEndY() + 16,
    theme: "striped",
    styles: { fontSize: 9 },
    headStyles: { fillColor: brand, textColor: 255 },
    alternateRowStyles: { fillColor: light },
    head: [["Data", "Tipo", "Valor", "Observação"]],
    body: monthReserve.length
      ? monthReserve.map((item) => [dateLabel(item.date), item.type, money(item.amount), item.note || "-"])
      : [["Nenhuma movimentação neste mês", "", "", ""]],
  });

  // Rodapé com numeração de páginas
  const pageCount = doc.internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i += 1) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(150, 150, 150);
    doc.text(`Página ${i} de ${pageCount}`, pageWidth - 30, doc.internal.pageSize.getHeight() - 10);
  }

  doc.save(`financas_${selectedMonth}.pdf`);
  showToast("PDF gerado com sucesso!");
});

// ==========================================================
// Esqueci minha senha + mostrar/ocultar senha
// ==========================================================
function showAuthPanel(panel) {
  const loginForm = document.querySelector("#auth-form");
  const resetForm = document.querySelector("#auth-reset-form");
  const newPassForm = document.querySelector("#auth-newpass-form");
  const forgotBtn = document.querySelector("#auth-forgot-btn");
  const switchBox = document.querySelector(".auth-switch");
  const subtitle = document.querySelector("#auth-subtitle");
  const errorBox = document.querySelector("#auth-error");
  const infoBox = document.querySelector("#auth-info");

  errorBox.classList.add("hidden");
  infoBox.classList.add("hidden");
  loginForm.classList.toggle("hidden", panel !== "login");
  forgotBtn.classList.toggle("hidden", panel !== "login");
  switchBox.classList.toggle("hidden", panel !== "login");
  resetForm.classList.toggle("hidden", panel !== "reset");
  newPassForm.classList.toggle("hidden", panel !== "newpass");

  if (panel === "reset") {
    subtitle.textContent = "Informe o e-mail da sua conta para receber um link de nova senha";
    const loginEmail = document.querySelector("#auth-email").value.trim();
    const resetEmail = document.querySelector("#auth-reset-email");
    if (loginEmail && !resetEmail.value) resetEmail.value = loginEmail;
    resetEmail.focus();
  } else if (panel === "newpass") {
    subtitle.textContent = "Crie uma nova senha para a sua conta";
    document.querySelector("#auth-new-password").focus();
  } else {
    subtitle.textContent = isSignUpMode
      ? "Crie uma conta para gerenciar suas finanças"
      : "Entre na sua conta para sincronizar seus dados";
  }
}

function showAuthInfo(message) {
  const infoBox = document.querySelector("#auth-info");
  infoBox.textContent = message;
  infoBox.classList.remove("hidden");
}

function showAuthErrorMessage(message) {
  const errorBox = document.querySelector("#auth-error");
  errorBox.textContent = message;
  errorBox.classList.remove("hidden");
}

document.querySelector("#auth-forgot-btn")?.addEventListener("click", () => showAuthPanel("reset"));
document.querySelector("#auth-reset-back")?.addEventListener("click", () => showAuthPanel("login"));

document.querySelector("#auth-reset-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabase) return;
  const submitBtn = document.querySelector("#auth-reset-submit");
  const email = document.querySelector("#auth-reset-email").value.trim();
  document.querySelector("#auth-error").classList.add("hidden");
  document.querySelector("#auth-info").classList.add("hidden");
  submitBtn.disabled = true;

  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${window.location.origin}/`,
  });

  submitBtn.disabled = false;
  if (error) {
    showAuthErrorMessage(`Não foi possível enviar o link: ${error.message}`);
    return;
  }
  showAuthInfo(`Se existir uma conta com ${email}, enviamos um link para criar uma nova senha. Confira a caixa de entrada e o spam.`);
});

document.querySelector("#auth-newpass-form")?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabase) return;
  const submitBtn = document.querySelector("#auth-newpass-submit");
  const password = document.querySelector("#auth-new-password").value;
  const confirmation = document.querySelector("#auth-new-password-confirm").value;
  document.querySelector("#auth-error").classList.add("hidden");

  if (password.length < 6) {
    showAuthErrorMessage("A senha precisa ter pelo menos 6 caracteres.");
    return;
  }
  if (password !== confirmation) {
    showAuthErrorMessage("As duas senhas não são iguais. Digite de novo.");
    return;
  }

  submitBtn.disabled = true;
  const { error } = await supabase.auth.updateUser({ password });
  submitBtn.disabled = false;

  if (error) {
    showAuthErrorMessage(`Não foi possível salvar a nova senha: ${error.message}`);
    return;
  }

  passwordRecoveryMode = false;
  if (window.location.hash) history.replaceState(null, "", window.location.pathname + window.location.search);
  document.querySelector("#auth-newpass-form").reset();
  showAuthPanel("login");
  showToast("Senha alterada. Você já está conectado.");
  await checkAuth();
});

// Botão de olho: mostra ou oculta o campo de senha ao lado
document.addEventListener("click", (event) => {
  const toggle = event.target.closest("[data-toggle-password]");
  if (!toggle) return;
  const input = document.getElementById(toggle.dataset.togglePassword);
  if (!input) return;
  const willShow = input.type === "password";
  input.type = willShow ? "text" : "password";
  toggle.setAttribute("aria-pressed", String(willShow));
  toggle.setAttribute("aria-label", willShow ? "Ocultar senha" : "Mostrar senha");
  toggle.classList.toggle("is-visible", willShow);
});

// App Initialization
if (isConfigured) {
  supabase.auth.onAuthStateChange((event) => {
    if (event === "PASSWORD_RECOVERY") passwordRecoveryMode = true;
    checkAuth();
  });
  
  checkAuth();
}


if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("/sw.js")
      .then((reg) => console.log("[SW] Registrado com sucesso:", reg.scope))
      .catch((error) => console.error("[SW] Falha ao registrar:", error));
  });
}

// Menu Drawer Logic
const drawerMenu = document.getElementById("drawer-menu");
const drawerBackdrop = document.getElementById("drawer-backdrop");
const menuToggle = document.getElementById("menu-toggle");
const menuClose = document.getElementById("menu-close");
const appShell = document.querySelector(".app-shell");

function toggleDrawer() {
  if (!drawerMenu) return;
  const isOpen = drawerMenu.classList.contains("open");
  if (isOpen) {
    drawerMenu.classList.remove("open");
    if(drawerBackdrop) drawerBackdrop.classList.add("hidden");
    if(menuToggle) menuToggle.setAttribute("aria-expanded", "false");
  } else {
    drawerMenu.classList.add("open");
    if(drawerBackdrop) drawerBackdrop.classList.remove("hidden");
    if(menuToggle) menuToggle.setAttribute("aria-expanded", "true");
  }
}

if (menuToggle) menuToggle.addEventListener("click", toggleDrawer);
if (menuClose) menuClose.addEventListener("click", toggleDrawer);
if (drawerBackdrop) drawerBackdrop.addEventListener("click", toggleDrawer);

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && drawerMenu && drawerMenu.classList.contains("open")) {
    toggleDrawer();
  }
});

const navTabsArray = document.querySelectorAll(".nav-tab");
navTabsArray.forEach((tab) => {
  tab.addEventListener("click", () => {
    if (drawerMenu && drawerMenu.classList.contains("open")) {
      toggleDrawer();
    }
  });
});


initForms();
initBillsSortingControls();
updateInstallButtonVisibility();
render();