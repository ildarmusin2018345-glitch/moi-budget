const STORAGE_KEY = "my-budget-v1";
const expenses = ["Продукты", "Транспорт", "Жильё", "Здоровье", "Развлечения", "Прочее"];
const incomes = ["Зарплата", "Подработка", "Подарки", "Прочее"];
const $ = id => document.getElementById(id);
const money = cents => (cents / 100).toLocaleString("ru-RU", {
  style: "currency", currency: "RUB", minimumFractionDigits: 0, maximumFractionDigits: 2
});
const toCents = amount => Math.round(Number(amount) * 100);
const id = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
const safe = value => String(value).replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);

function today() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}
const currentMonth = today().slice(0, 7);
function exampleDate(day) {
  return currentMonth + "-" + String(Math.min(day, Number(today().slice(8)))).padStart(2, "0");
}
function emptyState() {
  return { transactions: [], budgets: {}, goals: [], demo: false };
}
function demoState() {
  const examples = [
    ["income", "Зарплата", "Зарплата", 85000, 1],
    ["expense", "Жильё", "Аренда квартиры", 24000, 3],
    ["expense", "Продукты", "Продукты на неделю", 4200, 6],
    ["expense", "Транспорт", "Проезд", 1800, 9],
    ["expense", "Развлечения", "Кафе", 1250, 12],
    ["expense", "Продукты", "Магазин", 2350, 16]
  ];
  return {
    transactions: examples.map(([type, category, description, amount, day]) => ({
      id: id(), type, category, description, amount: toCents(amount), date: exampleDate(day)
    })),
    budgets: { [currentMonth]: { "Продукты": 1500000, "Транспорт": 400000, "Жильё": 2400000, "Развлечения": 500000 } },
    goals: [{ id: id(), name: "Отпуск", target: 5000000, saved: 1000000 }],
    demo: true
  };
}

function load() {
  try {
    const data = localStorage.getItem(STORAGE_KEY);
    if (data) {
      const parsed = JSON.parse(data);
      if (Array.isArray(parsed.transactions) && parsed.budgets && Array.isArray(parsed.goals)) return parsed;
    }
  } catch (e) { console.warn("Не удалось прочитать данные", e); }
  return demoState();
}
let state = load();
let month = currentMonth;
let toastTimer;
function notify(message) {
  $("toast").textContent = message;
  $("toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("show"), 3200);
}
function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    notify("Браузер не разрешил сохранить данные. Они могут исчезнуть после обновления.");
  }
}

function sum(transactions, type) {
  return transactions.filter(t => t.type === type).reduce((total, t) => total + t.amount, 0);
}
function reserved() {
  return state.goals.reduce((total, goal) => total + goal.saved, 0);
}
function available() {
  return sum(state.transactions, "income") - sum(state.transactions, "expense") - reserved();
}
function monthTransactions() {
  return state.transactions.filter(t => t.date.slice(0, 7) === month);
}
function monthLabel() {
  const [year, part] = month.split("-").map(Number);
  return new Date(year, part - 1, 1).toLocaleDateString("ru-RU", { month: "long", year: "numeric" });
}
function dateLabel(date) {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "2-digit" });
}
function options(items) {
  return items.map(item => '<option value="' + safe(item) + '">' + safe(item) + '</option>').join("");
}
function updateCategories() {
  $("transaction-category").innerHTML = options($("transaction-form").elements.type.value === "income" ? incomes : expenses);
}
function renderSummary(transactions) {
  $("available").textContent = money(available());
  $("available").classList.toggle("negative", available() < 0);
  $("total-income").textContent = money(sum(transactions, "income"));
  $("total-expense").textContent = money(sum(transactions, "expense"));
  $("reserved").textContent = money(reserved());
  $("demo-notice").hidden = !state.demo;
}
function renderTransactions(transactions) {
  $("operation-count").textContent = "Операций: " + transactions.length;
  $("transaction-empty").hidden = transactions.length > 0;
  $("transaction-list").innerHTML = [...transactions].sort((a,b) => b.date.localeCompare(a.date)).map(t => {
    const isIncome = t.type === "income";
    return '<tr><td><div class="transaction-name">' + safe(t.description) + '</div><div class="transaction-category">' + safe(t.category) +
      '</div></td><td class="date">' + dateLabel(t.date) +
      '</td><td class="amount ' + (isIncome ? "positive" : "") + '">' + (isIncome ? "+" : "−") + money(t.amount) +
      '</td><td><button class="delete-btn" data-delete-transaction="' + safe(t.id) + '" aria-label="Удалить операцию ' + safe(t.description) + '" title="Удалить">×</button></td></tr>';
  }).join("");
}
function renderBudgets(transactions) {
  const budgets = state.budgets[month] || {};
  const spent = category => transactions.filter(t => t.type === "expense" && t.category === category).reduce((total,t) => total + t.amount, 0);
  const categories = expenses.filter(category => budgets[category] || spent(category));
  const planned = Object.values(budgets).reduce((total,value) => total + value, 0);
  const spentTotal = sum(transactions, "expense");
  $("plan-month").textContent = monthLabel();
  $("plan-total").textContent = money(spentTotal) + " / " + money(planned);
  $("budget-empty").hidden = categories.length > 0;
  $("budget-list").innerHTML = categories.map(category => {
    const limit = budgets[category] || 0;
    const used = spent(category);
    const over = limit > 0 && used > limit;
    const percent = limit ? Math.min(100, used / limit * 100) : 0;
    const desc = !limit ? "Лимит не установлен" : over ? "Превышение: " + money(used-limit) : "Осталось: " + money(limit-used);
    return '<div class="budget-row"><div class="budget-top"><span>' + safe(category) + '</span><span>' + money(used) +
      ' / ' + (limit ? money(limit) : "без лимита") + '</span></div><div class="track" role="progressbar" aria-label="Расход бюджета: ' + safe(category) + '" aria-valuenow="' + Math.round(percent) +
      '" aria-valuemin="0" aria-valuemax="100"><div class="fill ' + (over ? "over" : "") + '" style="width:' + percent + '%"></div></div><div class="budget-bottom"><span class="' + (over ? "negative" : "") + '">' + desc +
      '</span><span>' + (limit ? Math.round(used/limit*100) + "%" : "") + '</span></div></div>';
  }).join("");
}
function renderGoals() {
  $("goal-empty").hidden = state.goals.length > 0;
  $("goal-list").innerHTML = state.goals.map(goal => {
    const percent = Math.min(100, goal.saved / goal.target * 100);
    return '<div class="goal"><div class="goal-top"><h4>' + safe(goal.name) + '</h4><span>' + (goal.saved >= goal.target ? "Цель достигнута" : Math.floor(percent) + "%") +
      '</span></div><div class="goal-amount">' + money(goal.saved) + ' <small>из ' + money(goal.target) +
      '</small></div><div class="track" role="progressbar" aria-label="Накоплено на ' + safe(goal.name) + '" aria-valuenow="' + Math.round(percent) +
      '" aria-valuemin="0" aria-valuemax="100"><div class="fill" style="width:' + percent +
      '%"></div></div><div class="goal-actions"><button class="primary" data-add-goal="' + safe(goal.id) +
      '">Пополнить</button><button class="secondary" data-withdraw-goal="' + safe(goal.id) +
      '">Снять</button><button class="delete-btn" data-delete-goal="' + safe(goal.id) + '" aria-label="Удалить цель ' + safe(goal.name) + '" title="Удалить">×</button></div></div>';
  }).join("");
}
function render() {
  const transactions = monthTransactions();
  renderSummary(transactions);
  renderTransactions(transactions);
  renderBudgets(transactions);
  renderGoals();
}
function changeMonth(value) {
  if (!/^\d{4}-\d{2}$/.test(value)) return;
  month = value;
  $("period").value = month;
  $("transaction-form").elements.date.value = month === currentMonth ? today() : month + "-01";
  render();
}
function reset() {
  if (!confirm("Удалить все операции, планы и цели в этом браузере?")) return;
  state = emptyState();
  save();
  render();
  notify("Данные очищены");
}
$("period").addEventListener("change", e => changeMonth(e.target.value));
$("reset").addEventListener("click", reset);
$("clear-demo").addEventListener("click", reset);
$("transaction-form").querySelectorAll('input[name="type"]').forEach(el => el.addEventListener("change", updateCategories));
$("transaction-form").addEventListener("submit", e => {
  e.preventDefault();
  const data = new FormData(e.target);
  const description = String(data.get("description")).trim();
  const amount = toCents(data.get("amount"));
  const date = data.get("date");
  if (!description || !Number.isSafeInteger(amount) || amount <= 0 || !date) {
    notify("Введите название, дату и положительную сумму");
    return;
  }
  state.transactions.push({ id: id(), type: data.get("type"), category: data.get("category"), description, amount, date });
  save();
  e.target.elements.amount.value = "";
  e.target.elements.description.value = "";
  changeMonth(date.slice(0, 7));
  e.target.elements.date.value = date;
  notify("Операция добавлена");
});
$("transaction-list").addEventListener("click", e => {
  const button = e.target.closest("[data-delete-transaction]");
  if (!button || !confirm("Удалить эту операцию?")) return;
  state.transactions = state.transactions.filter(t => t.id !== button.dataset.deleteTransaction);
  save();
  render();
  notify("Операция удалена");
});
$("budget-form").addEventListener("submit", e => {
  e.preventDefault();
  const data = new FormData(e.target);
  const category = data.get("category");
  const amount = toCents(data.get("amount"));
  if (!Number.isSafeInteger(amount) || amount < 0) return notify("Введите корректную сумму");
  if (!state.budgets[month]) state.budgets[month] = {};
  if (amount === 0) delete state.budgets[month][category];
  else state.budgets[month][category] = amount;
  save();
  render();
  e.target.elements.amount.value = "";
  notify("Лимит сохранён");
});
$("goal-form").addEventListener("submit", e => {
  e.preventDefault();
  const data = new FormData(e.target);
  const name = String(data.get("name")).trim();
  const target = toCents(data.get("target"));
  if (!name || !Number.isSafeInteger(target) || target <= 0) return notify("Введите название и целевую сумму");
  state.goals.push({ id: id(), name, target, saved: 0 });
  save();
  e.target.reset();
  render();
  notify("Цель создана");
});
function openContribution(goal, mode) {
  const isDeposit = mode === "deposit";
  const max = isDeposit ? Math.max(0, available()) : goal.saved;
  if (max <= 0) return notify(isDeposit ? "Нет свободных средств для пополнения" : "На цели пока нет накоплений");
  const form = $("contribution-form");
  form.elements.goalId.value = goal.id;
  form.elements.mode.value = mode;
  form.elements.amount.value = "";
  form.elements.amount.max = max / 100;
  $("dialog-title").textContent = (isDeposit ? "Пополнить: " : "Снять со счёта: ") + goal.name;
  $("dialog-hint").textContent = "Доступно: " + money(max);
  $("confirm-contribution").textContent = isDeposit ? "Пополнить" : "Снять";
  $("goal-dialog").showModal();
}
$("goal-list").addEventListener("click", e => {
  const button = e.target.closest("button");
  if (!button) return;
  const { addGoal, withdrawGoal, deleteGoal } = button.dataset;
  const goal = state.goals.find(g => g.id === (addGoal || withdrawGoal || deleteGoal));
  if (!goal) return;
  if (addGoal || withdrawGoal) openContribution(goal, addGoal ? "deposit" : "withdraw");
  else if (confirm("Удалить цель? Накопленная сумма вернётся в свободные средства.")) {
    state.goals = state.goals.filter(g => g.id !== goal.id);
    save();
    render();
    notify("Цель удалена");
  }
});
$("cancel-contribution").addEventListener("click", () => $("goal-dialog").close());
$("contribution-form").addEventListener("submit", e => {
  e.preventDefault();
  const data = new FormData(e.target);
  const goal = state.goals.find(g => g.id === data.get("goalId"));
  if (!goal) return;
  const amount = toCents(data.get("amount"));
  const deposit = data.get("mode") === "deposit";
  if (!Number.isSafeInteger(amount) || amount <= 0 || amount > (deposit ? available() : goal.saved)) {
    notify("Недостаточно средств или неверная сумма");
    return;
  }
  goal.saved += deposit ? amount : -amount;
  save();
  render();
  $("goal-dialog").close();
  notify(deposit ? "Накопления пополнены" : "Средства возвращены в свободный остаток");
});
document.querySelectorAll(".nav-link").forEach(link => link.addEventListener("click", () => {
  document.querySelectorAll(".nav-link").forEach(item => item.classList.toggle("active", item === link));
}));
$("budget-category").innerHTML = options(expenses);
updateCategories();
changeMonth(currentMonth);
save();
