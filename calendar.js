/* ==========================================================================
   calendar.js
   Календарь в стиле Google Calendar / Notion:
   - просмотр по месяцам, сегодняшний день выделен
   - цветные точки-метки: привычки, дедлайны целей, финансовые операции, напоминания
   - клик по дню открывает список событий этого дня
   ========================================================================== */

const CAL_MARKER_COLORS = {
  habitDone: '#386A20',
  habitPending: '#79747E',
  goal: '#7D5260',
  income: '#2E7D32',
  expense: '#BA1A1A',
  reminder: '#F9A825',
};

/* ==========================================================================
   Сбор данных за диапазон дат для отображения в сетке календаря
   ========================================================================== */

async function getCalendarData(rangeStart, rangeEnd) {
  const [habits, allLogs, goals, allTx, allReminders] = await Promise.all([
    HabitsAPI.search({}),
    HabitLogsAPI.getAll(),
    GoalsAPI.getAll(),
    FinanceAPI.getAll(),
    RemindersAPI.getAll(),
  ]);

  const map = {};
  const cursor = new Date(rangeStart);
  while (cursor <= rangeEnd) {
    const dStr = formatDate(cursor);
    const dayHabits = [];
    for (const h of habits) {
      if (isHabitScheduledForDate(h, cursor)) {
        const done = allLogs.some((l) => l.habitId === h.id && l.date === dStr);
        dayHabits.push({ habit: h, done });
      }
    }
    map[dStr] = { habits: dayHabits, goals: [], transactions: [], reminders: [] };
    cursor.setDate(cursor.getDate() + 1);
  }

  goals.forEach((g) => {
    if (g.deadline && map[g.deadline]) map[g.deadline].goals.push(g);
  });

  allTx.forEach((t) => {
    if (map[t.date]) map[t.date].transactions.push(t);
  });

  allReminders.forEach((r) => {
    const occurrences = getReminderOccurrencesInRange(r, rangeStart, rangeEnd);
    occurrences.forEach((occDate) => {
      const dStr = formatDate(occDate);
      if (map[dStr]) map[dStr].reminders.push({ reminder: r, time: occDate });
    });
  });

  return map;
}

/* ==========================================================================
   Рендер сетки месяца
   ========================================================================== */

async function renderCalendarView() {
  const year = state.calendarMonth.getFullYear();
  const month = state.calendarMonth.getMonth();
  document.getElementById('calendar-month-label').textContent = `${MONTH_NAMES[month]} ${year}`;

  // Начало сетки — понедельник той недели, где 1-е число; конец — воскресенье недели с последним числом
  const firstOfMonth = new Date(year, month, 1);
  const lastOfMonth = new Date(year, month + 1, 0);

  let leadDays = firstOfMonth.getDay() - 1;
  if (leadDays < 0) leadDays = 6;
  const gridStart = new Date(firstOfMonth);
  gridStart.setDate(gridStart.getDate() - leadDays);

  let trailDays = 7 - lastOfMonth.getDay() - 1;
  if (trailDays === 7) trailDays = 0;
  if (lastOfMonth.getDay() === 0) trailDays = 0; // воскресенье уже последний день недели
  const gridEnd = new Date(lastOfMonth);
  gridEnd.setDate(gridEnd.getDate() + trailDays);
  // гарантируем полные 6 строк (42 ячейки) для стабильной высоты и красивого вида
  const totalCells = Math.round((gridEnd - gridStart) / 86400000) + 1;
  if (totalCells < 42) gridEnd.setDate(gridEnd.getDate() + (42 - totalCells));

  const dataMap = await getCalendarData(gridStart, gridEnd);

  const gridEl = document.getElementById('calendar-grid');
  gridEl.innerHTML = '';

  ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].forEach((wd, i) => {
    const el = document.createElement('div');
    el.className = 'cal-weekday-header' + (i >= 5 ? ' weekend' : '');
    el.textContent = wd;
    gridEl.appendChild(el);
  });

  const todayString = todayStr();
  const cursor = new Date(gridStart);
  while (cursor <= gridEnd) {
    const dStr = formatDate(cursor);
    const isCurrentMonth = cursor.getMonth() === month;
    const isToday = dStr === todayString;
    const dayData = dataMap[dStr] || { habits: [], goals: [], transactions: [], reminders: [] };

    const cell = document.createElement('div');
    cell.className = 'cal-month-day';
    if (!isCurrentMonth) cell.classList.add('dim');
    if (isToday) cell.classList.add('today');
    if (cursor.getDay() === 0 || cursor.getDay() === 6) cell.classList.add('weekend');
    cell.dataset.date = dStr;

    const markers = buildMarkersHtml(dayData);

    cell.innerHTML = `
      <span class="cal-day-number">${cursor.getDate()}</span>
      <div class="cal-day-markers">${markers}</div>
    `;
    cell.addEventListener('click', () => openDayDetail(dStr));
    gridEl.appendChild(cell);

    cursor.setDate(cursor.getDate() + 1);
  }
}

function buildMarkersHtml(dayData) {
  const dots = [];
  dayData.habits.forEach((h) => dots.push(h.done ? CAL_MARKER_COLORS.habitDone : CAL_MARKER_COLORS.habitPending));
  dayData.goals.forEach(() => dots.push(CAL_MARKER_COLORS.goal));
  dayData.transactions.forEach((t) => dots.push(t.type === 'income' ? CAL_MARKER_COLORS.income : CAL_MARKER_COLORS.expense));
  dayData.reminders.forEach(() => dots.push(CAL_MARKER_COLORS.reminder));

  const maxDots = 4;
  const shown = dots.slice(0, maxDots);
  let html = shown.map((color) => `<span class="cal-dot" style="background:${color}"></span>`).join('');
  if (dots.length > maxDots) html += `<span class="cal-dot-more">+${dots.length - maxDots}</span>`;
  return html;
}

function shiftCalendarMonth(delta) {
  state.calendarMonth = new Date(state.calendarMonth.getFullYear(), state.calendarMonth.getMonth() + delta, 1);
  renderCalendarView();
}

function goToCalendarToday() {
  state.calendarMonth = new Date();
  renderCalendarView();
}

/* ==========================================================================
   Детальный просмотр дня (модальное окно со списком событий)
   ========================================================================== */

async function openDayDetail(dateStr) {
  state.selectedCalendarDate = dateStr;
  await renderDayDetail();
  openModal('modal-day-detail');
}

async function renderDayDetail() {
  const dateStr = state.selectedCalendarDate;
  const dateObj = new Date(dateStr + 'T00:00:00');
  const dayStart = new Date(dateStr + 'T00:00:00');
  const dayEnd = new Date(dateStr + 'T23:59:59');

  document.getElementById('day-detail-title').textContent = formatDayDetailTitle(dateObj);

  const dataMap = await getCalendarData(dayStart, dayEnd);
  const dayData = dataMap[dateStr] || { habits: [], goals: [], transactions: [], reminders: [] };

  renderDayHabitsSection(dayData.habits, dateStr);
  renderDayGoalsSection(dayData.goals);
  renderDayTransactionsSection(dayData.transactions);
  renderDayRemindersSection(dayData.reminders);

  document.getElementById('day-detail-add-reminder').onclick = () => {
    const defaultTime = toDatetimeLocalValue(new Date(dateStr + 'T09:00:00'));
    openReminderForm(null, null).then(() => {
      document.getElementById('reminder-datetime').value = defaultTime;
    });
  };
}

function formatDayDetailTitle(dateObj) {
  const weekday = ['Воскресенье', 'Понедельник', 'Вторник', 'Среда', 'Четверг', 'Пятница', 'Суббота'][dateObj.getDay()];
  return `${weekday}, ${dateObj.getDate()} ${MONTH_NAMES[dateObj.getMonth()].toLowerCase()}`;
}

function renderDayHabitsSection(habitEntries, dateStr) {
  const section = document.getElementById('day-detail-habits');
  const list = document.getElementById('day-detail-habits-list');
  list.innerHTML = '';
  section.classList.toggle('hidden', habitEntries.length === 0);

  habitEntries.forEach(({ habit, done }) => {
    const row = document.createElement('div');
    row.className = 'day-event-row';
    row.innerHTML = `
      <div class="day-event-icon" style="background:${habit.color}22;color:${habit.color}">${escapeHtml(habit.icon)}</div>
      <div class="day-event-info"><div class="day-event-title">${escapeHtml(habit.name)}</div></div>
      <button class="check-btn small ${done ? 'done' : ''}" style="--habit-color:${habit.color}">${done ? '✓' : ''}</button>
    `;
    row.querySelector('.check-btn').addEventListener('click', async (e) => {
      e.stopPropagation();
      await HabitLogsAPI.toggle(habit.id, dateStr);
      renderDayDetail();
      if (state.currentView === 'habits') renderHabits();
      if (state.currentView === 'calendar') renderCalendarView();
    });
    row.querySelector('.day-event-info').addEventListener('click', () => { closeModal(); openHabitDetail(habit.id); });
    list.appendChild(row);
  });
}

function renderDayGoalsSection(goals) {
  const section = document.getElementById('day-detail-goals');
  const list = document.getElementById('day-detail-goals-list');
  list.innerHTML = '';
  section.classList.toggle('hidden', goals.length === 0);

  goals.forEach((goal) => {
    const row = document.createElement('div');
    row.className = 'day-event-row';
    row.innerHTML = `
      <div class="day-event-icon" style="background:#7D526022;color:#7D5260">🎯</div>
      <div class="day-event-info">
        <div class="day-event-title">${escapeHtml(goal.title)}</div>
        <div class="day-event-subtitle">Дедлайн · прогресс ${goal.progress}%</div>
      </div>
    `;
    row.addEventListener('click', () => { closeModal(); openGoalForm(goal); });
    list.appendChild(row);
  });
}

function renderDayTransactionsSection(transactions) {
  const section = document.getElementById('day-detail-finance');
  const list = document.getElementById('day-detail-finance-list');
  list.innerHTML = '';
  section.classList.toggle('hidden', transactions.length === 0);

  transactions.forEach((t) => {
    const row = document.createElement('div');
    row.className = 'day-event-row';
    const color = t.type === 'income' ? CAL_MARKER_COLORS.income : CAL_MARKER_COLORS.expense;
    row.innerHTML = `
      <div class="day-event-icon" style="background:${color}22;color:${color}">${t.type === 'income' ? '💵' : '🧾'}</div>
      <div class="day-event-info">
        <div class="day-event-title">${escapeHtml(t.category)}</div>
        ${t.note ? `<div class="day-event-subtitle">${escapeHtml(t.note)}</div>` : ''}
      </div>
      <div class="day-event-amount" style="color:${color}">${t.type === 'income' ? '+' : '−'}${formatMoney(t.amount)}</div>
    `;
    row.addEventListener('click', () => { closeModal(); openTransactionForm(t); });
    list.appendChild(row);
  });
}

function renderDayRemindersSection(reminderEntries) {
  const section = document.getElementById('day-detail-reminders');
  const list = document.getElementById('day-detail-reminders-list');
  list.innerHTML = '';
  section.classList.toggle('hidden', reminderEntries.length === 0);

  reminderEntries.forEach(({ reminder, time }) => {
    const row = document.createElement('div');
    row.className = 'day-event-row';
    row.innerHTML = `
      <div class="day-event-icon" style="background:#F9A82522;color:#F9A825">🔔</div>
      <div class="day-event-info">
        <div class="day-event-title">${escapeHtml(reminder.title)}</div>
        <div class="day-event-subtitle">${pad2(time.getHours())}:${pad2(time.getMinutes())} · ${REPEAT_LABELS[reminder.repeat]}</div>
      </div>
    `;
    row.addEventListener('click', () => { closeModal(); openReminderForm(reminder); });
    list.appendChild(row);
  });
}
