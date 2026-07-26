/* ==========================================================================
   app.js
   Основная логика интерфейса: навигация, рендер списков, модальные окна,
   обработка событий. Работает поверх database.js (данные) и charts.js
   (диаграммы).
   ========================================================================== */

/* ==========================================================================
   Глобальное состояние приложения
   ========================================================================== */
const state = {
  currentView: 'habits',
  habitsFilter: { text: '', frequency: 'all' },
  goalsFilter: { text: '', status: 'all' },
  financeFilter: { type: 'all' },
  currentMonth: formatMonth(new Date()),
  habitDetailId: null,
  habitCalMonth: new Date(),
  editingSubtasks: [], // временный список подзадач при создании/редактировании цели (ещё не сохранённой)
  calendarMonth: new Date(),
  selectedCalendarDate: null,
};

/* ==========================================================================
   Утилиты дат
   ========================================================================== */
function pad2(n) { return String(n).padStart(2, '0'); }
function formatDate(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
function formatMonth(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}`; }
function todayStr() { return formatDate(new Date()); }
const WEEKDAY_NAMES = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const MONTH_NAMES = ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'];

function formatMoney(n) {
  return Number(n).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' ₽';
}

function daysBetween(dateStr1, dateStr2) {
  const d1 = new Date(dateStr1);
  const d2 = new Date(dateStr2);
  return Math.round((d2 - d1) / 86400000);
}

/* ==========================================================================
   Toast-уведомления
   ========================================================================== */
let toastTimer = null;
function showToast(message) {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.add('hidden'), 2200);
}

/* ==========================================================================
   Тема (светлая / тёмная)
   ========================================================================== */
function initTheme() {
  const saved = localStorage.getItem('theme');
  const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  const isDark = saved ? saved === 'dark' : prefersDark;
  setTheme(isDark);
}
function setTheme(isDark) {
  document.documentElement.classList.toggle('dark', isDark);
  document.getElementById('theme-toggle-btn').textContent = isDark ? '☀️' : '🌙';
  localStorage.setItem('theme', isDark ? 'dark' : 'light');
}
function toggleTheme() {
  setTheme(!document.documentElement.classList.contains('dark'));
  refreshCurrentViewCharts(); // перерисовать графики под новую тему
}

/* ==========================================================================
   Навигация между вкладками
   ========================================================================== */
const VIEW_TITLES = { habits: 'Привычки', calendar: 'Календарь', goals: 'Цели', finance: 'Финансы', stats: 'Статистика' };

function switchView(viewName) {
  state.currentView = viewName;
  document.querySelectorAll('.view').forEach((el) => el.classList.add('hidden'));
  document.getElementById(`view-${viewName}`).classList.remove('hidden');
  document.querySelectorAll('.nav-item').forEach((el) => {
    el.classList.toggle('active', el.dataset.view === viewName);
  });
  document.getElementById('page-title').textContent = VIEW_TITLES[viewName];
  document.getElementById('fab-add').classList.toggle('hidden', viewName === 'stats');
  document.getElementById('fab-add').title = viewName === 'calendar' ? 'Добавить напоминание' : 'Добавить';

  if (viewName === 'habits') renderHabits();
  if (viewName === 'calendar') renderCalendarView();
  if (viewName === 'goals') renderGoals();
  if (viewName === 'finance') renderFinance();
  if (viewName === 'stats') renderStats();
}

/* ==========================================================================
   Модальные окна: базовые open/close
   ========================================================================== */
function openModal(modalId) {
  document.getElementById('modal-overlay').classList.remove('hidden');
  document.querySelectorAll('.modal-sheet').forEach((el) => el.classList.add('hidden'));
  document.getElementById(modalId).classList.remove('hidden');
}
function closeModal() {
  document.getElementById('modal-overlay').classList.add('hidden');
}

/* ==========================================================================
   ===============================  ПРИВЫЧКИ  ==============================
   ========================================================================== */

/** Возвращает true, если привычка "активна" для данной даты (по её частоте) */
function isHabitScheduledForDate(habit, dateObj) {
  if (habit.frequency === 'daily') return true;
  if (habit.frequency === 'weekly') return habit.weekDays.includes(dateObj.getDay());
  if (habit.frequency === 'monthly') return dateObj.getDate() === Number(habit.monthDay);
  return true;
}

/** Считает текущую серию (streak) последовательных выполнений привычки */
function calcStreak(habit, logs) {
  const doneDates = new Set(logs.map((l) => l.date));
  let streak = 0;
  let cursor = new Date();
  // идём назад от сегодняшнего дня, пока встречаем выполненные (или не запланированные) дни
  for (let i = 0; i < 366; i++) {
    const dStr = formatDate(cursor);
    const scheduled = isHabitScheduledForDate(habit, cursor);
    if (scheduled) {
      if (doneDates.has(dStr)) {
        streak++;
      } else if (dStr === todayStr()) {
        // сегодняшний день ещё можно выполнить — не прерываем серию
      } else {
        break;
      }
    }
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

/** Процент выполнения привычки за всё время её существования */
function calcCompletionPercent(habit, logs) {
  const created = new Date(habit.createdAt);
  const now = new Date();
  let scheduledCount = 0;
  const cursor = new Date(created);
  cursor.setHours(0, 0, 0, 0);
  const end = new Date(now);
  end.setHours(0, 0, 0, 0);
  while (cursor <= end) {
    if (isHabitScheduledForDate(habit, cursor)) scheduledCount++;
    cursor.setDate(cursor.getDate() + 1);
  }
  if (scheduledCount === 0) return 0;
  return Math.round((logs.length / scheduledCount) * 100);
}

async function renderHabits() {
  const habits = await HabitsAPI.search({ text: state.habitsFilter.text, frequency: state.habitsFilter.frequency });
  const listEl = document.getElementById('habits-list');
  const emptyEl = document.getElementById('habits-empty');
  listEl.innerHTML = '';

  if (habits.length === 0) {
    emptyEl.classList.remove('hidden');
    return;
  }
  emptyEl.classList.add('hidden');

  for (const habit of habits) {
    const logs = await HabitLogsAPI.getAllForHabit(habit.id);
    const streak = calcStreak(habit, logs);
    const doneToday = logs.some((l) => l.date === todayStr());
    const scheduledToday = isHabitScheduledForDate(habit, new Date());

    const card = document.createElement('div');
    card.className = 'habit-card';
    card.style.setProperty('--habit-color', habit.color);
    card.innerHTML = `
      <div class="habit-icon">${escapeHtml(habit.icon)}</div>
      <div class="habit-info">
        <div class="habit-name">${escapeHtml(habit.name)}</div>
        <div class="habit-meta">
          <span>${frequencyLabel(habit)}</span>
          ${streak > 0 ? `<span class="streak-badge">🔥 ${streak}</span>` : ''}
        </div>
      </div>
      <button class="check-btn ${doneToday ? 'done' : ''}" data-habit-id="${habit.id}" ${!scheduledToday ? 'style="opacity:.35"' : ''}>
        ${doneToday ? '✓' : ''}
      </button>
    `;
    card.querySelector('.habit-info').addEventListener('click', () => openHabitDetail(habit.id));
    card.querySelector('.habit-icon').addEventListener('click', () => openHabitDetail(habit.id));
    card.querySelector('.check-btn').addEventListener('click', async (e) => {
      e.stopPropagation();
      await HabitLogsAPI.toggle(habit.id, todayStr());
      renderHabits();
    });
    listEl.appendChild(card);
  }
}

function frequencyLabel(habit) {
  if (habit.frequency === 'daily') return 'Ежедневно';
  if (habit.frequency === 'weekly') {
    const days = habit.weekDays.slice().sort().map((d) => WEEKDAY_NAMES[d]).join(', ');
    return days || 'По дням недели';
  }
  if (habit.frequency === 'monthly') return `${habit.monthDay}-е число месяца`;
  return '';
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str ?? '';
  return div.innerHTML;
}

/* ---------- Форма создания/редактирования привычки ---------- */

let selectedWeekDays = [];

function openHabitForm(habit = null) {
  const form = document.getElementById('habit-form');
  form.reset();
  document.getElementById('habit-id').value = habit ? habit.id : '';
  document.getElementById('habit-modal-title').textContent = habit ? 'Редактировать привычку' : 'Новая привычка';
  document.getElementById('habit-delete-btn').classList.toggle('hidden', !habit);
  document.getElementById('habit-name').value = habit ? habit.name : '';
  document.getElementById('habit-description').value = habit ? habit.description : '';
  document.getElementById('habit-category').value = habit ? habit.category : '';
  document.getElementById('habit-icon').value = habit ? habit.icon : '✅';
  document.getElementById('habit-color').value = habit ? habit.color : '#6750A4';
  document.getElementById('habit-monthday').value = habit ? habit.monthDay : 1;

  selectedWeekDays = habit ? [...habit.weekDays] : [];
  updateWeekdayButtons();

  const freq = habit ? habit.frequency : 'daily';
  setFrequencySegment(freq);

  populateDatalist('habit-categories-list', HabitsAPI);
  openModal('modal-habit');
}

function setFrequencySegment(freq) {
  document.querySelectorAll('#habit-frequency-segmented .segment').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.value === freq);
  });
  document.getElementById('habit-weekdays-picker').classList.toggle('hidden', freq !== 'weekly');
  document.getElementById('habit-monthday-label').classList.toggle('hidden', freq !== 'monthly');
}

function updateWeekdayButtons() {
  document.querySelectorAll('.weekday-btn').forEach((btn) => {
    btn.classList.toggle('active', selectedWeekDays.includes(Number(btn.dataset.day)));
  });
}

async function populateDatalist(datalistId, api) {
  const items = await api.getAll();
  const categories = [...new Set(items.map((i) => i.category).filter(Boolean))];
  const datalist = document.getElementById(datalistId);
  datalist.innerHTML = categories.map((c) => `<option value="${escapeHtml(c)}"></option>`).join('');
}

async function saveHabitForm(e) {
  e.preventDefault();
  const id = document.getElementById('habit-id').value;
  const freq = document.querySelector('#habit-frequency-segmented .segment.active').dataset.value;
  const data = {
    name: document.getElementById('habit-name').value.trim(),
    description: document.getElementById('habit-description').value.trim(),
    category: document.getElementById('habit-category').value.trim() || 'Общее',
    frequency: freq,
    weekDays: selectedWeekDays,
    monthDay: Number(document.getElementById('habit-monthday').value) || 1,
    icon: document.getElementById('habit-icon').value.trim() || '✅',
    color: document.getElementById('habit-color').value,
  };
  if (!data.name) return;

  if (id) {
    await HabitsAPI.update(Number(id), data);
    showToast('Привычка обновлена');
  } else {
    await HabitsAPI.create(data);
    showToast('Привычка создана');
  }
  closeModal();
  renderHabits();
}

async function deleteCurrentHabit() {
  const id = Number(document.getElementById('habit-id').value);
  if (!id) return;
  if (!confirm('Удалить эту привычку вместе со всей историей выполнения?')) return;
  await HabitsAPI.remove(id);
  closeModal();
  showToast('Привычка удалена');
  renderHabits();
}

/* ---------- Детальный просмотр привычки: календарь, серия, статистика ---------- */

async function openHabitDetail(habitId) {
  state.habitDetailId = habitId;
  state.habitCalMonth = new Date();
  await renderHabitDetail();
  openModal('modal-habit-detail');
}

async function renderHabitDetail() {
  const habit = await HabitsAPI.getById(state.habitDetailId);
  if (!habit) return;
  const logs = await HabitLogsAPI.getAllForHabit(habit.id);

  document.getElementById('habit-detail-title').textContent = `${habit.icon} ${habit.name}`;
  document.getElementById('habit-detail-streak').textContent = calcStreak(habit, logs);
  document.getElementById('habit-detail-percent').textContent = calcCompletionPercent(habit, logs) + '%';
  document.getElementById('habit-detail-total').textContent = logs.length;

  renderHabitCalendar(habit, logs);

  document.getElementById('habit-detail-edit-btn').onclick = () => openHabitForm(habit);
}

function renderHabitCalendar(habit, logs) {
  const doneDates = new Set(logs.map((l) => l.date));
  const year = state.habitCalMonth.getFullYear();
  const month = state.habitCalMonth.getMonth();

  document.getElementById('habit-cal-label').textContent = `${MONTH_NAMES[month]} ${year}`;

  const calEl = document.getElementById('habit-calendar');
  calEl.innerHTML = '';
  ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].forEach((wd) => {
    const el = document.createElement('div');
    el.className = 'cal-weekday';
    el.textContent = wd;
    calEl.appendChild(el);
  });

  const firstDay = new Date(year, month, 1);
  let leadingEmpty = firstDay.getDay() - 1; // понедельник = начало недели
  if (leadingEmpty < 0) leadingEmpty = 6;

  for (let i = 0; i < leadingEmpty; i++) {
    const el = document.createElement('div');
    el.className = 'cal-day empty';
    calEl.appendChild(el);
  }

  const daysInMonth = new Date(year, month + 1, 0).getDate();
  for (let day = 1; day <= daysInMonth; day++) {
    const dateObj = new Date(year, month, day);
    const dStr = formatDate(dateObj);
    const el = document.createElement('div');
    el.className = 'cal-day';
    if (doneDates.has(dStr)) el.classList.add('done');
    if (dStr === todayStr()) el.classList.add('today');
    el.textContent = day;
    if (isHabitScheduledForDate(habit, dateObj) && dateObj <= new Date()) {
      el.style.cursor = 'pointer';
      el.addEventListener('click', async () => {
        await HabitLogsAPI.toggle(habit.id, dStr);
        await renderHabitDetail();
        renderHabits();
      });
    }
    calEl.appendChild(el);
  }
}

/* ==========================================================================
   ===============================  ЦЕЛИ  ===================================
   ========================================================================== */

async function renderGoals() {
  const goals = await GoalsAPI.search({ text: state.goalsFilter.text, status: state.goalsFilter.status });
  const listEl = document.getElementById('goals-list');
  const emptyEl = document.getElementById('goals-empty');
  listEl.innerHTML = '';

  if (goals.length === 0) {
    emptyEl.classList.remove('hidden');
    return;
  }
  emptyEl.classList.add('hidden');

  goals.sort((a, b) => (a.completed === b.completed ? 0 : a.completed ? 1 : -1));

  for (const goal of goals) {
    const card = document.createElement('div');
    card.className = 'goal-card' + (goal.completed ? ' completed' : '');
    const isOverdue = goal.deadline && !goal.completed && goal.deadline < todayStr();
    card.innerHTML = `
      <div class="goal-card-top">
        <div>
          <div class="goal-title">${goal.completed ? '✅ ' : ''}${escapeHtml(goal.title)}</div>
          <span class="goal-category">${escapeHtml(goal.category)}</span>
        </div>
      </div>
      ${goal.deadline ? `<div class="goal-deadline ${isOverdue ? 'overdue' : ''}">📅 до ${formatDateDisplay(goal.deadline)}${isOverdue ? ' — просрочено' : ''}</div>` : ''}
      <div class="progress-track"><div class="progress-fill" style="width:${goal.progress}%"></div></div>
      <div class="goal-progress-label">${goal.progress}%</div>
    `;
    card.addEventListener('click', () => openGoalForm(goal));
    listEl.appendChild(card);
  }
}

function formatDateDisplay(dateStr) {
  const [y, m, d] = dateStr.split('-');
  return `${d}.${m}.${y}`;
}

async function openGoalForm(goal = null) {
  const form = document.getElementById('goal-form');
  form.reset();
  document.getElementById('goal-id').value = goal ? goal.id : '';
  document.getElementById('goal-modal-title').textContent = goal ? 'Редактировать цель' : 'Новая цель';
  document.getElementById('goal-delete-btn').classList.toggle('hidden', !goal);
  document.getElementById('goal-title').value = goal ? goal.title : '';
  document.getElementById('goal-description').value = goal ? goal.description : '';
  document.getElementById('goal-category').value = goal ? goal.category : '';
  document.getElementById('goal-deadline').value = goal ? goal.deadline || '' : '';
  document.getElementById('goal-progress').value = goal ? goal.progress : 0;
  document.getElementById('goal-progress-value').textContent = (goal ? goal.progress : 0) + '%';

  populateDatalist('goal-categories-list', GoalsAPI);

  const subtasksList = document.getElementById('goal-subtasks-list');
  subtasksList.innerHTML = '';
  if (goal) {
    const subtasks = await SubtasksAPI.getAllForGoal(goal.id);
    subtasks.forEach((st) => addSubtaskRow(st));
    document.getElementById('goal-progress').disabled = subtasks.length > 0;
  } else {
    document.getElementById('goal-progress').disabled = false;
  }

  openModal('modal-goal');
}

function addSubtaskRow(subtask) {
  const list = document.getElementById('goal-subtasks-list');
  const row = document.createElement('div');
  row.className = 'subtask-row' + (subtask.completed ? ' completed' : '');
  row.dataset.id = subtask.id;
  row.innerHTML = `
    <input type="checkbox" ${subtask.completed ? 'checked' : ''} />
    <span>${escapeHtml(subtask.title)}</span>
    <button type="button" class="remove-subtask">✕</button>
  `;
  row.querySelector('input').addEventListener('change', async () => {
    await SubtasksAPI.toggle(subtask.id);
    row.classList.toggle('completed');
    await refreshGoalProgressPreview();
  });
  row.querySelector('.remove-subtask').addEventListener('click', async () => {
    await SubtasksAPI.remove(subtask.id);
    row.remove();
    await refreshGoalProgressPreview();
  });
  list.appendChild(row);
}

async function refreshGoalProgressPreview() {
  const goalId = Number(document.getElementById('goal-id').value);
  if (!goalId) return;
  const goal = await GoalsAPI.getById(goalId);
  document.getElementById('goal-progress').value = goal.progress;
  document.getElementById('goal-progress-value').textContent = goal.progress + '%';
  const subtasks = await SubtasksAPI.getAllForGoal(goalId);
  document.getElementById('goal-progress').disabled = subtasks.length > 0;
}

async function addNewSubtask() {
  const input = document.getElementById('new-subtask-input');
  const title = input.value.trim();
  if (!title) return;
  let goalId = Number(document.getElementById('goal-id').value);

  // Если цель ещё не сохранена — сохраняем её "черновиком" перед добавлением подзадач
  if (!goalId) {
    goalId = await saveGoalForm(null, true);
  }
  const id = await SubtasksAPI.create(goalId, title);
  const subtask = { id, goalId, title, completed: false };
  addSubtaskRow(subtask);
  input.value = '';
  await refreshGoalProgressPreview();
}

async function saveGoalForm(e, returnIdOnly = false) {
  if (e) e.preventDefault();
  const id = document.getElementById('goal-id').value;
  const data = {
    title: document.getElementById('goal-title').value.trim(),
    description: document.getElementById('goal-description').value.trim(),
    category: document.getElementById('goal-category').value.trim() || 'Общее',
    deadline: document.getElementById('goal-deadline').value || null,
    progress: Number(document.getElementById('goal-progress').value),
  };
  if (!data.title) {
    if (returnIdOnly) data.title = 'Новая цель';
    else return;
  }

  let goalId;
  if (id) {
    goalId = Number(id);
    await GoalsAPI.update(goalId, { ...data, completed: data.progress === 100 });
  } else {
    goalId = await GoalsAPI.create(data);
    document.getElementById('goal-id').value = goalId;
  }

  if (returnIdOnly) return goalId;

  showToast(id ? 'Цель обновлена' : 'Цель создана');
  closeModal();
  renderGoals();
}

async function deleteCurrentGoal() {
  const id = Number(document.getElementById('goal-id').value);
  if (!id) return;
  if (!confirm('Удалить эту цель со всеми подзадачами?')) return;
  await GoalsAPI.remove(id);
  closeModal();
  showToast('Цель удалена');
  renderGoals();
}

/* ==========================================================================
   ===============================  ФИНАНСЫ  ================================
   ========================================================================== */

async function renderFinance() {
  document.getElementById('current-month-label').textContent = formatMonthDisplay(state.currentMonth);

  const monthTx = await FinanceAPI.getForMonth(state.currentMonth);
  const income = monthTx.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const expense = monthTx.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);

  document.getElementById('sum-income').textContent = formatMoney(income);
  document.getElementById('sum-expense').textContent = formatMoney(expense);
  document.getElementById('sum-balance').textContent = formatMoney(income - expense);

  const budget = await FinanceAPI.getBudget(state.currentMonth);
  const budgetText = document.getElementById('budget-text');
  const track = document.getElementById('budget-progress-track');
  const fill = document.getElementById('budget-progress-fill');
  if (budget) {
    const percent = Math.min(100, Math.round((expense / budget.amount) * 100));
    budgetText.textContent = `Бюджет: ${formatMoney(expense)} из ${formatMoney(budget.amount)}`;
    track.style.display = 'block';
    fill.style.width = percent + '%';
    fill.classList.toggle('over', expense > budget.amount);
  } else {
    budgetText.textContent = 'Бюджет на месяц не задан';
    track.style.display = 'none';
  }

  let list = monthTx;
  if (state.financeFilter.type !== 'all') list = list.filter((t) => t.type === state.financeFilter.type);

  const listEl = document.getElementById('finance-list');
  const emptyEl = document.getElementById('finance-empty');
  listEl.innerHTML = '';
  if (list.length === 0) {
    emptyEl.classList.remove('hidden');
    return;
  }
  emptyEl.classList.add('hidden');

  for (const t of list) {
    const card = document.createElement('div');
    card.className = 'transaction-card ' + t.type;
    card.innerHTML = `
      <div class="tx-icon">${t.type === 'income' ? '💵' : '🧾'}</div>
      <div class="tx-info">
        <div class="tx-category">${escapeHtml(t.category)}</div>
        ${t.note ? `<div class="tx-note">${escapeHtml(t.note)}</div>` : ''}
        <div class="tx-date">${formatDateDisplay(t.date)}</div>
      </div>
      <div class="tx-amount">${t.type === 'income' ? '+' : '−'}${formatMoney(t.amount)}</div>
    `;
    card.addEventListener('click', () => openTransactionForm(t));
    listEl.appendChild(card);
  }
}

function formatMonthDisplay(monthStr) {
  const [y, m] = monthStr.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${y}`;
}

function shiftMonth(delta) {
  const [y, m] = state.currentMonth.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  state.currentMonth = formatMonth(d);
  renderFinance();
}

function openTransactionForm(t = null) {
  const form = document.getElementById('transaction-form');
  form.reset();
  document.getElementById('transaction-id').value = t ? t.id : '';
  document.getElementById('transaction-modal-title').textContent = t ? 'Редактировать операцию' : 'Новая операция';
  document.getElementById('transaction-delete-btn').classList.toggle('hidden', !t);
  document.getElementById('transaction-remind-btn').classList.toggle('hidden', !t);
  document.getElementById('transaction-amount').value = t ? t.amount : '';
  document.getElementById('transaction-category').value = t ? t.category : '';
  document.getElementById('transaction-date').value = t ? t.date : todayStr();
  document.getElementById('transaction-note').value = t ? t.note : '';

  const type = t ? t.type : 'expense';
  document.querySelectorAll('#transaction-type-segmented .segment').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.value === type);
  });

  populateDatalist('transaction-categories-list', FinanceAPI);
  openModal('modal-transaction');
}

async function saveTransactionForm(e) {
  e.preventDefault();
  const id = document.getElementById('transaction-id').value;
  const type = document.querySelector('#transaction-type-segmented .segment.active').dataset.value;
  const data = {
    type,
    amount: Number(document.getElementById('transaction-amount').value),
    category: document.getElementById('transaction-category').value.trim() || 'Прочее',
    date: document.getElementById('transaction-date').value,
    note: document.getElementById('transaction-note').value.trim(),
  };
  if (!data.amount || !data.date) return;

  if (id) {
    await FinanceAPI.update(Number(id), data);
    showToast('Операция обновлена');
  } else {
    await FinanceAPI.create(data);
    showToast('Операция добавлена');
  }
  closeModal();
  state.currentMonth = data.date.slice(0, 7);
  renderFinance();
}

async function deleteCurrentTransaction() {
  const id = Number(document.getElementById('transaction-id').value);
  if (!id) return;
  if (!confirm('Удалить эту операцию?')) return;
  await FinanceAPI.remove(id);
  closeModal();
  showToast('Операция удалена');
  renderFinance();
}

function openBudgetForm() {
  document.getElementById('budget-form').reset();
  FinanceAPI.getBudget(state.currentMonth).then((b) => {
    document.getElementById('budget-amount').value = b ? b.amount : '';
  });
  openModal('modal-budget');
}

async function saveBudgetForm(e) {
  e.preventDefault();
  const amount = Number(document.getElementById('budget-amount').value);
  await FinanceAPI.setBudget(state.currentMonth, amount);
  closeModal();
  showToast('Бюджет сохранён');
  renderFinance();
}

/* ==========================================================================
   ===============================  СТАТИСТИКА  =============================
   ========================================================================== */

const PALETTE = ['#6750A4', '#7D5260', '#386A20', '#B3261E', '#006874', '#984061', '#8C5000', '#4A6363'];

async function renderStats() {
  await renderHabitsLineChart();
  await renderHabitsPieChart();
  await renderGoalsBarChart();
  await renderFinancePieChart();
  await renderFinanceLineChart();
}

/** Диаграмма: сколько привычек выполнено за каждый из последних 14 дней */
async function renderHabitsLineChart() {
  const habits = await HabitsAPI.search({});
  const allLogs = await HabitLogsAPI.getAll();
  const doneByDate = {};
  allLogs.forEach((l) => { doneByDate[l.date] = (doneByDate[l.date] || 0) + 1; });

  const points = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const dStr = formatDate(d);
    points.push({ label: `${d.getDate()}.${pad2(d.getMonth() + 1)}`, value: doneByDate[dStr] || 0 });
  }
  drawLineChart(document.getElementById('chart-habits-line'), points, { color: '#6750A4', minMax: habits.length });
}

/** Диаграмма: распределение привычек по категориям */
async function renderHabitsPieChart() {
  const habits = await HabitsAPI.search({});
  const byCategory = {};
  habits.forEach((h) => { byCategory[h.category] = (byCategory[h.category] || 0) + 1; });

  const data = Object.entries(byCategory).map(([label, value], i) => ({ label, value, color: PALETTE[i % PALETTE.length] }));
  drawPieChart(document.getElementById('chart-habits-pie'), data);
  renderLegend('legend-habits-pie', data);
}

/** Диаграмма: прогресс по каждой цели (столбцы) */
async function renderGoalsBarChart() {
  const goals = await GoalsAPI.getAll();
  const bars = goals.slice(0, 8).map((g, i) => ({
    label: g.title.length > 8 ? g.title.slice(0, 7) + '…' : g.title,
    value: g.progress,
    color: PALETTE[i % PALETTE.length],
  }));
  drawBarChart(document.getElementById('chart-goals-bar'), bars);
}

/** Круговая диаграмма расходов по категориям за текущий месяц */
async function renderFinancePieChart() {
  const monthTx = await FinanceAPI.getForMonth(state.currentMonth);
  const expenses = monthTx.filter((t) => t.type === 'expense');
  const byCategory = {};
  expenses.forEach((t) => { byCategory[t.category] = (byCategory[t.category] || 0) + t.amount; });

  const data = Object.entries(byCategory).map(([label, value], i) => ({ label, value, color: PALETTE[i % PALETTE.length] }));
  drawPieChart(document.getElementById('chart-finance-pie'), data);
  renderLegend('legend-finance-pie', data);
}

/** Линейный график доходов/расходов за последние 6 месяцев */
async function renderFinanceLineChart() {
  const all = await FinanceAPI.getAll();
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date();
    d.setMonth(d.getMonth() - i);
    months.push(formatMonth(d));
  }
  const points = months.map((m) => {
    const monthTx = all.filter((t) => t.date.startsWith(m));
    const expense = monthTx.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
    return { label: m.slice(5), value: expense };
  });
  drawLineChart(document.getElementById('chart-finance-line'), points, { color: '#B3261E' });
}

function renderLegend(elId, data) {
  const el = document.getElementById(elId);
  el.innerHTML = data.map((d) => `
    <div class="legend-item"><span class="legend-dot" style="background:${d.color}"></span>${escapeHtml(d.label)}</div>
  `).join('');
}

function refreshCurrentViewCharts() {
  if (state.currentView === 'stats') renderStats();
}

/* ==========================================================================
   Экспорт / импорт данных
   ========================================================================== */

async function exportBackup() {
  const data = await BackupAPI.exportAll();
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `life-tracker-backup-${todayStr()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  showToast('Резервная копия сохранена');
}

function importBackup(file) {
  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const data = JSON.parse(e.target.result);
      if (!confirm('Импорт заменит все текущие данные резервной копией. Продолжить?')) return;
      await BackupAPI.importAll(data);
      showToast('Данные импортированы');
      switchView(state.currentView);
    } catch (err) {
      console.error(err);
      showToast('Ошибка при чтении файла');
    }
  };
  reader.readAsText(file);
}

/* ==========================================================================
   Инициализация приложения и привязка событий
   ========================================================================== */

async function init() {
  initTheme();

  try {
    await initDB();
  } catch (err) {
    console.error('Не удалось открыть базу данных', err);
    showToast('Ошибка доступа к базе данных');
    return;
  }

  // --- Навигация ---
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.view));
  });

  // --- Тема ---
  document.getElementById('theme-toggle-btn').addEventListener('click', toggleTheme);

  // --- Меню (экспорт/импорт) ---
  const menuBtn = document.getElementById('menu-btn');
  const menuDropdown = document.getElementById('menu-dropdown');
  menuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    menuDropdown.classList.toggle('hidden');
  });
  document.addEventListener('click', () => menuDropdown.classList.add('hidden'));
  document.getElementById('export-btn').addEventListener('click', exportBackup);
  document.getElementById('import-btn').addEventListener('click', () => document.getElementById('import-file-input').click());
  document.getElementById('import-file-input').addEventListener('change', (e) => {
    if (e.target.files[0]) importBackup(e.target.files[0]);
    e.target.value = '';
  });

  // --- Модальные окна: закрытие ---
  document.getElementById('modal-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'modal-overlay') closeModal();
  });
  document.querySelectorAll('.close-modal').forEach((btn) => btn.addEventListener('click', closeModal));

  // --- FAB (кнопка добавления) ---
  document.getElementById('fab-add').addEventListener('click', () => {
    if (state.currentView === 'habits') openHabitForm();
    if (state.currentView === 'goals') openGoalForm();
    if (state.currentView === 'finance') openTransactionForm();
    if (state.currentView === 'calendar') openReminderForm();
  });

  /* ---------- Привычки: события ---------- */
  document.getElementById('habits-search').addEventListener('input', (e) => {
    state.habitsFilter.text = e.target.value;
    renderHabits();
  });
  document.querySelectorAll('#habits-filters .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#habits-filters .chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      state.habitsFilter.frequency = chip.dataset.freq;
      renderHabits();
    });
  });
  document.getElementById('habit-form').addEventListener('submit', saveHabitForm);
  document.getElementById('habit-delete-btn').addEventListener('click', deleteCurrentHabit);
  document.querySelectorAll('#habit-frequency-segmented .segment').forEach((btn) => {
    btn.addEventListener('click', () => setFrequencySegment(btn.dataset.value));
  });
  document.querySelectorAll('.weekday-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const day = Number(btn.dataset.day);
      const idx = selectedWeekDays.indexOf(day);
      if (idx >= 0) selectedWeekDays.splice(idx, 1);
      else selectedWeekDays.push(day);
      updateWeekdayButtons();
    });
  });
  document.getElementById('habit-cal-prev').addEventListener('click', () => {
    state.habitCalMonth.setMonth(state.habitCalMonth.getMonth() - 1);
    renderHabitDetail();
  });
  document.getElementById('habit-cal-next').addEventListener('click', () => {
    state.habitCalMonth.setMonth(state.habitCalMonth.getMonth() + 1);
    renderHabitDetail();
  });

  /* ---------- Календарь: события ---------- */
  document.getElementById('cal-prev-month').addEventListener('click', () => shiftCalendarMonth(-1));
  document.getElementById('cal-next-month').addEventListener('click', () => shiftCalendarMonth(1));
  document.getElementById('cal-today-btn').addEventListener('click', goToCalendarToday);

  /* ---------- Напоминания: быстрые кнопки в карточках привычки/цели/операции ---------- */
  document.getElementById('habit-detail-remind-btn').addEventListener('click', async () => {
    const habit = await HabitsAPI.getById(state.habitDetailId);
    closeModal();
    openReminderForm(null, { type: 'habit', id: habit.id, label: habit.name });
  });
  document.getElementById('goal-remind-btn').addEventListener('click', async () => {
    const id = document.getElementById('goal-id').value;
    const title = document.getElementById('goal-title').value.trim() || 'Цель';
    let goalId = id ? Number(id) : await saveGoalForm(null, true);
    closeModal();
    openReminderForm(null, { type: 'goal', id: goalId, label: title });
  });
  document.getElementById('transaction-remind-btn').addEventListener('click', () => {
    const id = document.getElementById('transaction-id').value;
    if (!id) return;
    const category = document.getElementById('transaction-category').value.trim() || 'Операция';
    closeModal();
    openReminderForm(null, { type: 'transaction', id: Number(id), label: category });
  });

  /* ---------- Цели: события ---------- */
  document.getElementById('goals-search').addEventListener('input', (e) => {
    state.goalsFilter.text = e.target.value;
    renderGoals();
  });
  document.querySelectorAll('#goals-filters .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#goals-filters .chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      state.goalsFilter.status = chip.dataset.status;
      renderGoals();
    });
  });
  document.getElementById('goal-form').addEventListener('submit', saveGoalForm);
  document.getElementById('goal-delete-btn').addEventListener('click', deleteCurrentGoal);
  document.getElementById('add-subtask-btn').addEventListener('click', addNewSubtask);
  document.getElementById('new-subtask-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); addNewSubtask(); }
  });
  document.getElementById('goal-progress').addEventListener('input', (e) => {
    document.getElementById('goal-progress-value').textContent = e.target.value + '%';
  });

  /* ---------- Финансы: события ---------- */
  document.getElementById('month-prev').addEventListener('click', () => shiftMonth(-1));
  document.getElementById('month-next').addEventListener('click', () => shiftMonth(1));
  document.querySelectorAll('#finance-filters .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('#finance-filters .chip').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      state.financeFilter.type = chip.dataset.type;
      renderFinance();
    });
  });
  document.getElementById('transaction-form').addEventListener('submit', saveTransactionForm);
  document.getElementById('transaction-delete-btn').addEventListener('click', deleteCurrentTransaction);
  document.querySelectorAll('#transaction-type-segmented .segment').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#transaction-type-segmented .segment').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });
  document.getElementById('set-budget-btn').addEventListener('click', openBudgetForm);
  document.getElementById('budget-form').addEventListener('submit', saveBudgetForm);

  // --- Первый рендер ---
  switchView('habits');

  // --- Напоминания: разрешения на уведомления + периодическая проверка ---
  initReminders();

  // --- Регистрация service worker (для офлайн-работы и установки на экран) ---
  registerServiceWorker();
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('service-worker.js').catch((err) => {
        console.warn('Service worker не зарегистрирован (возможно, сайт открыт без http/https):', err);
      });
    });
  }
}

document.addEventListener('DOMContentLoaded', init);
