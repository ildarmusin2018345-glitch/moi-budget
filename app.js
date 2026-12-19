const expenses = ["Продукты", "Транспорт", "Жильё", "Здоровье", "Развлечения", "Прочее"];
const incomes = ["Зарплата", "Подработка", "Подарки", "Прочее"];
const $ = id => document.getElementById(id);
const money = cents => (cents / 100).toLocaleString("ru-RU", {
  style: "currency", currency: "RUB", minimumFractionDigits: 0, maximumFractionDigits: 2
});
const toCents = amount => Math.round(Number(amount) * 100);
const safe = value => String(value).replace(/[&<>"']/g, char => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
})[char]);

function today() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}
const currentMonth = today().slice(0, 7);

// В браузере сохраняется только сессия Supabase Auth.
// Сами финансовые данные загружаются из PostgreSQL.
let state = {transactions: [], budgets: {}, goals: []};
let month = currentMonth;
let user = null;
let db = null;
let dataReady = false;
let busy = false;
let recovery = false;
let toastTimer;
let loadVersion = 0;

function notify(message) {
  $("toast").textContent = message;
  $("toast").classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("show"), 3200);
}
function authMessage(message, error = false) {
  $("auth-message").textContent = message;
  $("auth-message").classList.toggle("error", error);
}
function authError(error) {
  if (error?.message === "Invalid login credentials") return "Неверная почта или пароль.";
  if (error?.message === "Email not confirmed") return "Сначала подтвердите электронную почту.";
  if (error?.message?.includes("rate limit")) return "Слишком много запросов. Попробуйте позже.";
  return error?.message || "Не удалось выполнить запрос. Проверьте подключение.";
}
function syncError(message) {
  $("sync-notice").hidden = !message;
  $("sync-message").textContent = message || "";
}
function setButtons() {
  // Не даём выполнять операции до загрузки записей или во время записи.
  document.querySelectorAll("#dashboard form button, #dashboard .delete-btn, #dashboard .goal-actions button, #confirm-contribution")
    .forEach(button => button.disabled = busy || !dataReady);
}
async function fetchRows(table, sortColumn, uid) {
  const rows = [];
  const pageSize = 100;
  for (let start = 0; ; start += pageSize) {
    let query = db.from(table).select("*").eq("user_id", uid).order(sortColumn);
    if (table === "budgets") query = query.order("category");
    const { data, error } = await query.range(start, start + pageSize - 1);
    if (error) throw error;
    if (!data) throw new Error("Не удалось загрузить данные.");
    rows.push(...data);
    if (data.length < pageSize) return rows;
  }
}
async function loadData() {
  if (!user || recovery) return false;
  const uid = user.id;
  const version = ++loadVersion;
  dataReady = false;
  setButtons();
  try {
    const [transactions, budgets, goals] = await Promise.all([
      fetchRows("transactions", "id", uid),
      fetchRows("budgets", "month", uid),
      fetchRows("goals", "id", uid)
    ]);
    if (user?.id !== uid || version !== loadVersion) return false;
    state = {
      transactions: transactions.map(row => ({...row, amount: Number(row.amount)})),
      budgets: {},
      goals: goals.map(row => ({...row, target: Number(row.target), saved: Number(row.saved)}))
    };
    for (const row of budgets) {
      if (!state.budgets[row.month]) state.budgets[row.month] = {};
      state.budgets[row.month][row.category] = Number(row.amount);
    }
    dataReady = true;
    syncError("");
    render();
    return true;
  } catch (error) {
    if (user?.id === uid && version === loadVersion) {
      syncError("Не удалось загрузить записи из базы. " + authError(error));
    }
    return false;
  } finally {
    if (version === loadVersion) setButtons();
  }
}
async function mutate(action, message, done) {
  if (!user || !dataReady || busy) return;
  const uid = user.id;
  busy = true;
  setButtons();
  try {
    await action(uid);
    if (user?.id !== uid) return;
    if (done) done();
    const loaded = await loadData();
    if (user?.id === uid) notify(loaded ? message : "Изменение сохранено. Обновите записи кнопкой «Повторить».");
  } catch (error) {
    if (user?.id === uid) notify("Не удалось сохранить: " + authError(error));
  } finally {
    busy = false;
    setButtons();
  }
}
async function checked(request) {
  const result = await request;
  if (result.error) throw result.error;
  return result.data;
}
function showAuth() {
  $("sidebar").hidden = true;
  $("dashboard").hidden = true;
  $("auth-screen").hidden = false;
}
function showDashboard() {
  $("auth-screen").hidden = true;
  $("sidebar").hidden = false;
  $("dashboard").hidden = false;
  $("account-email").textContent = user.email || "";
}
function clearState() {
  ++loadVersion;
  state = {transactions: [], budgets: {}, goals: []};
  dataReady = false;
  busy = false;
  if ($("goal-dialog").open) $("goal-dialog").close();
  render();
  setButtons();
}
async function applySession(event, session) {
  if (event === "PASSWORD_RECOVERY" && session?.user) {
    recovery = true;
    user = session.user;
    clearState();
    showAuth();
    $("auth-form").hidden = true;
    $("password-form").hidden = false;
    authMessage("Введите новый пароль.");
    return;
  }
  if (!session?.user) {
    recovery = false;
    user = null;
    clearState();
    $("auth-form").hidden = false;
    $("password-form").hidden = true;
    showAuth();
    return;
  }
  if (recovery) return; 
  if (user?.id === session.user.id && !$("dashboard").hidden) return;
  user = session.user;
  clearState();
  showDashboard();
  syncError("Загрузка данных…");
  await loadData();
}
function redirectUrl() {
  return location.origin + location.pathname;
}
function formCredentials() {
  const data = new FormData($("auth-form"));
  return {email: String(data.get("email")).trim(), password: String(data.get("password"))};
}
function authBusy(value) {
  $("auth-form").querySelectorAll("button").forEach(button => button.disabled = value);
  $("password-form").querySelectorAll("button").forEach(button => button.disabled = value);
}
async function authenticate(mode) {
  if (!db || !$("auth-form").reportValidity()) return;
  authBusy(true);
  authMessage("Подождите…");
  try {
    const credentials = formCredentials();
    const result = mode === "register"
      ? await db.auth.signUp({...credentials, options:{emailRedirectTo: redirectUrl()}})
      : await db.auth.signInWithPassword(credentials);
    if (result.error) throw result.error;
    if (result.data.session) authMessage("");
    else if (mode === "register") authMessage("Проверьте почту и подтвердите регистрацию. Затем войдите в личный кабинет.");
    $("auth-form").elements.password.value = "";
  } catch (error) { authMessage(authError(error), true); }
  finally { authBusy(false); }
}
async function logout() {
  if (!db) return;
  const {error} = await db.auth.signOut({scope:"local"});
  if (error) notify("Не удалось выйти: " + authError(error));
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

$("period").addEventListener("change", e => changeMonth(e.target.value));
$("logout").addEventListener("click", logout);
$("mobile-logout").addEventListener("click", logout);
$("retry-sync").addEventListener("click", () => {if (!busy) loadData();});
$("auth-form").addEventListener("submit", e => {e.preventDefault(); authenticate("login");});
$("register").addEventListener("click", () => authenticate("register"));
$("forgot-password").addEventListener("click", async () => {
  if (!db) return;
  const email = $("auth-form").elements.email;
  if (!email.reportValidity()) return;
  authBusy(true);
  try {
    await checked(db.auth.resetPasswordForEmail(email.value.trim(), {redirectTo: redirectUrl()}));
    authMessage("Если аккаунт существует, письмо для восстановления отправлено.");
  } catch (error) {authMessage(authError(error), true);}
  finally {authBusy(false);}
});
$("password-form").addEventListener("submit", async e => {
  e.preventDefault();
  authBusy(true);
  try {
    await checked(db.auth.updateUser({password: e.target.elements.password.value}));
    recovery = false;
    e.target.reset();
    $("password-form").hidden = true;
    $("auth-form").hidden = false;
    showDashboard();
    await loadData();
    notify("Пароль изменён");
  } catch (error) {authMessage(authError(error), true);}
  finally {authBusy(false);}
});
$("transaction-form").querySelectorAll('input[name="type"]').forEach(el => el.addEventListener("change", updateCategories));
$("transaction-form").addEventListener("submit", e => {
  e.preventDefault();
  const data = new FormData(e.target);
  const description = String(data.get("description")).trim();
  const amount = toCents(data.get("amount"));
  const date = data.get("date");
  if (!description || !Number.isSafeInteger(amount) || amount <= 0 || !date) return notify("Введите название, дату и положительную сумму");
  mutate(uid => checked(db.from("transactions").insert({
    user_id: uid, type: data.get("type"), category: data.get("category"), description, amount, date
  })), "Операция добавлена", () => {
    e.target.elements.amount.value = "";
    e.target.elements.description.value = "";
    changeMonth(date.slice(0, 7));
    e.target.elements.date.value = date;
  });
});
$("transaction-list").addEventListener("click", e => {
  const button = e.target.closest("[data-delete-transaction]");
  if (!button || !confirm("Удалить эту операцию?")) return;
  mutate(uid => checked(db.from("transactions").delete().eq("user_id", uid).eq("id", button.dataset.deleteTransaction)), "Операция удалена");
});
$("budget-form").addEventListener("submit", e => {
  e.preventDefault();
  const data = new FormData(e.target);
  const category = data.get("category");
  const amount = toCents(data.get("amount"));
  const chosenMonth = month;
  if (!Number.isSafeInteger(amount) || amount < 0) return notify("Введите корректную сумму");
  mutate(uid => checked(amount === 0
    ? db.from("budgets").delete().eq("user_id", uid).eq("month", chosenMonth).eq("category", category)
    : db.from("budgets").upsert({user_id: uid, month: chosenMonth, category, amount}, {onConflict:"user_id,month,category"})
  ), "Лимит сохранён", () => {e.target.elements.amount.value = "";});
});
$("goal-form").addEventListener("submit", e => {
  e.preventDefault();
  const data = new FormData(e.target);
  const name = String(data.get("name")).trim();
  const target = toCents(data.get("target"));
  if (!name || !Number.isSafeInteger(target) || target <= 0) return notify("Введите название и целевую сумму");
  mutate(uid => checked(db.from("goals").insert({user_id: uid, name, target, saved:0})), "Цель создана", () => e.target.reset());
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
  if (!button || !dataReady || busy) return;
  const { addGoal, withdrawGoal, deleteGoal } = button.dataset;
  const goal = state.goals.find(g => g.id === (addGoal || withdrawGoal || deleteGoal));
  if (!goal) return;
  if (addGoal || withdrawGoal) openContribution(goal, addGoal ? "deposit" : "withdraw");
  else if (confirm("Удалить цель? Накопленная сумма вернётся в свободные средства.")) {
    mutate(uid => checked(db.from("goals").delete().eq("user_id", uid).eq("id", goal.id)), "Цель удалена");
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
  // Условие saved защищает от перезаписи этой же цели в другой вкладке.
  mutate(async uid => {
    const changed = await checked(db.from("goals").update({saved: goal.saved + (deposit ? amount : -amount)})
      .eq("user_id", uid).eq("id", goal.id).eq("saved", goal.saved).select("id"));
    if (!changed?.length) throw new Error("Цель изменилась в другой вкладке. Обновите записи.");
  }, deposit ? "Накопления пополнены" : "Средства возвращены в свободный остаток", () => $("goal-dialog").close());
});
document.querySelectorAll(".nav-link").forEach(link => link.addEventListener("click", () => {
  document.querySelectorAll(".nav-link").forEach(item => item.classList.toggle("active", item === link));
}));
$("budget-category").innerHTML = options(expenses);
updateCategories();
changeMonth(currentMonth);
setButtons();

if (typeof SUPABASE_URL !== "string" || SUPABASE_URL.includes("YOUR_PROJECT_REF") ||
    typeof SUPABASE_KEY !== "string" || !SUPABASE_KEY.startsWith("sb_publishable_") ||
    SUPABASE_KEY.includes("YOUR_KEY")) {
  authMessage("Сначала подключите Supabase: укажите URL и publishable key в config.js.", true);
  authBusy(true);
} else if (!window.supabase) {
  authMessage("Не удалось загрузить Supabase. Проверьте интернет и обновите страницу.", true);
  authBusy(true);
} else {
  try {
    db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    db.auth.onAuthStateChange((event, session) => {
      // Не выполняем запросы к Supabase внутри блокирующего callback.
      setTimeout(() => applySession(event, session), 0);
    });
  } catch (error) {
    authMessage("Ошибка подключения: " + authError(error), true);
    authBusy(true);
  }
}
