/* ==========================================================================
   reminders.js
   Полноценная система напоминаний:
   - хранение в IndexedDB (через RemindersAPI из database.js)
   - повтор: без повтора / ежедневно / еженедельно / ежемесячно
   - показ через Notifications API (системное уведомление Android),
     а если браузер не поддерживает/запретил — красивое окно внутри приложения
   - привязка к привычкам, целям и финансовым операциям

   ВАЖНО (честное техническое ограничение): без собственного push-сервера
   браузер может показывать локальные напоминания только пока это приложение
   открыто (хотя бы в фоновой вкладке). Мы проверяем напоминания каждые
   30 секунд, пока приложение запущено, а также сразу при каждом открытии —
   поэтому "проспавшие" напоминания покажутся, как только вы откроете сайт.
   ========================================================================== */

let notificationPermission = ('Notification' in window) ? Notification.permission : 'unsupported';
let reminderCheckInterval = null;

const REPEAT_LABELS = {
  none: 'Без повтора',
  daily: 'Ежедневно',
  weekly: 'Еженедельно',
  monthly: 'Ежемесячно',
};

/* ==========================================================================
   Разрешение на уведомления
   ========================================================================== */

async function requestNotificationPermission() {
  if (!('Notification' in window)) {
    notificationPermission = 'unsupported';
    showToast('Этот браузер не поддерживает системные уведомления — напоминания будут показываться внутри приложения');
    return notificationPermission;
  }
  try {
    const result = await Notification.requestPermission();
    notificationPermission = result;
    if (result === 'granted') showToast('Уведомления включены 🔔');
    else if (result === 'denied') showToast('Уведомления запрещены — напоминания будут показываться внутри приложения');
    updateNotificationBanner();
    return result;
  } catch (err) {
    console.warn('Ошибка запроса разрешения на уведомления:', err);
    return notificationPermission;
  }
}

/** Обновляет баннер-подсказку в списке напоминаний в зависимости от статуса разрешения */
function updateNotificationBanner() {
  const banner = document.getElementById('notification-permission-banner');
  if (!banner) return;
  if (notificationPermission === 'granted') {
    banner.classList.add('hidden');
  } else {
    banner.classList.remove('hidden');
    const text = notificationPermission === 'unsupported'
      ? 'Системные уведомления не поддерживаются этим браузером. Напоминания будут показываться в виде окна внутри приложения, пока оно открыто.'
      : 'Включите уведомления, чтобы получать напоминания даже если приложение свёрнуто.';
    banner.querySelector('.banner-text').textContent = text;
    banner.querySelector('.banner-btn').classList.toggle('hidden', notificationPermission === 'unsupported');
  }
}

/* ==========================================================================
   Вычисление дат повторения напоминания
   ========================================================================== */

function advanceByRepeat(dateObj, repeat) {
  const d = new Date(dateObj);
  if (repeat === 'daily') d.setDate(d.getDate() + 1);
  else if (repeat === 'weekly') d.setDate(d.getDate() + 7);
  else if (repeat === 'monthly') d.setMonth(d.getMonth() + 1);
  return d;
}

/** Возвращает все моменты срабатывания напоминания в диапазоне [rangeStart, rangeEnd] (включительно) */
function getReminderOccurrencesInRange(reminder, rangeStart, rangeEnd) {
  const results = [];
  let occ = new Date(reminder.datetime);
  if (isNaN(occ.getTime())) return results;

  if (reminder.repeat === 'none') {
    if (occ >= rangeStart && occ <= rangeEnd) results.push(occ);
    return results;
  }

  let safety = 0;
  while (occ < rangeStart && safety < 500) {
    occ = advanceByRepeat(occ, reminder.repeat);
    safety++;
  }
  safety = 0;
  while (occ <= rangeEnd && safety < 500) {
    results.push(new Date(occ));
    occ = advanceByRepeat(occ, reminder.repeat);
    safety++;
  }
  return results;
}

/** Находит последний момент срабатывания напоминания, который уже наступил, но ещё не был показан */
function getDueOccurrence(reminder, now) {
  const start = new Date(reminder.datetime);
  if (isNaN(start.getTime())) return null;

  if (reminder.repeat === 'none') {
    if (start <= now && !reminder.lastFiredAt) return start;
    return null;
  }

  if (start > now) return null;

  let occ = new Date(start);
  let next = advanceByRepeat(occ, reminder.repeat);
  let safety = 0;
  while (next <= now && safety < 1000) {
    occ = next;
    next = advanceByRepeat(occ, reminder.repeat);
    safety++;
  }
  if (reminder.lastFiredAt && new Date(reminder.lastFiredAt) >= occ) return null;
  return occ;
}

/* ==========================================================================
   Периодическая проверка и показ напоминаний
   ========================================================================== */

function startReminderChecks() {
  checkDueReminders();
  clearInterval(reminderCheckInterval);
  reminderCheckInterval = setInterval(checkDueReminders, 30000); // каждые 30 секунд
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkDueReminders();
  });
}

async function checkDueReminders() {
  let reminders;
  try {
    reminders = await RemindersAPI.getAll();
  } catch (err) {
    return; // база ещё не готова
  }
  const now = new Date();
  for (const reminder of reminders) {
    if (!reminder.active) continue;
    const occurrence = getDueOccurrence(reminder, now);
    if (!occurrence) continue;

    await fireReminder(reminder, occurrence);

    const updates = { lastFiredAt: occurrence.toISOString() };
    if (reminder.repeat === 'none') updates.active = false;
    await RemindersAPI.update(reminder.id, updates);
  }
}

async function buildReminderBody(reminder) {
  if (reminder.message) return reminder.message;
  if (reminder.linkedType === 'habit') return 'Пора выполнить привычку';
  if (reminder.linkedType === 'goal') return 'Не забудьте про вашу цель';
  if (reminder.linkedType === 'transaction') return 'Напоминание о финансовой записи';
  return '';
}

async function fireReminder(reminder, occurrence) {
  const title = `🔔 ${reminder.title}`;
  const body = await buildReminderBody(reminder);

  // 1) Пытаемся показать системное уведомление через service worker (лучше всего для Android)
  if (notificationPermission === 'granted' && 'serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification(title, {
        body,
        icon: 'icons/icon-192.png',
        badge: 'icons/icon-192.png',
        tag: `reminder-${reminder.id}-${occurrence.getTime()}`,
        vibrate: [120, 60, 120],
      });
      return;
    } catch (err) {
      console.warn('Не удалось показать уведомление через service worker:', err);
    }
  }

  // 2) Обычное уведомление напрямую из страницы
  if (notificationPermission === 'granted' && 'Notification' in window) {
    try {
      new Notification(title, { body, icon: 'icons/icon-192.png' });
      return;
    } catch (err) {
      console.warn('Не удалось показать обычное уведомление:', err);
    }
  }

  // 3) Красивое окно внутри приложения (fallback)
  showInAppReminderPopup(reminder, body);
}

/* ==========================================================================
   Всплывающее окно напоминания внутри приложения (fallback)
   ========================================================================== */

function showInAppReminderPopup(reminder, body) {
  const overlay = document.getElementById('reminder-popup-overlay');
  document.getElementById('reminder-popup-title').textContent = reminder.title;
  document.getElementById('reminder-popup-body').textContent = body || '';
  document.getElementById('reminder-popup-time').textContent = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });

  const snoozeBtn = document.getElementById('reminder-popup-snooze');
  snoozeBtn.classList.toggle('hidden', reminder.repeat !== 'none');
  snoozeBtn.onclick = async () => {
    const newTime = new Date(Date.now() + 10 * 60000);
    await RemindersAPI.update(reminder.id, {
      datetime: toDatetimeLocalValue(newTime),
      active: true,
      lastFiredAt: null,
    });
    overlay.classList.add('hidden');
    showToast('Отложено на 10 минут');
  };

  document.getElementById('reminder-popup-dismiss').onclick = () => overlay.classList.add('hidden');

  overlay.classList.remove('hidden');
}

/** Форматирует Date в строку 'YYYY-MM-DDTHH:MM' для <input type="datetime-local"> и хранения */
function toDatetimeLocalValue(dateObj) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${dateObj.getFullYear()}-${pad(dateObj.getMonth() + 1)}-${pad(dateObj.getDate())}T${pad(dateObj.getHours())}:${pad(dateObj.getMinutes())}`;
}

/* ==========================================================================
   Форма создания/редактирования напоминания
   ========================================================================== */

/** linkedInfo (необязательно): { type: 'habit'|'goal'|'transaction', id, label } — для быстрого создания
    напоминания прямо из карточки привычки/цели/операции */
async function openReminderForm(reminder = null, linkedInfo = null) {
  const form = document.getElementById('reminder-form');
  form.reset();
  document.getElementById('reminder-id').value = reminder ? reminder.id : '';
  document.getElementById('reminder-modal-title').textContent = reminder ? 'Редактировать напоминание' : 'Новое напоминание';
  document.getElementById('reminder-delete-btn').classList.toggle('hidden', !reminder);

  document.getElementById('reminder-title').value = reminder ? reminder.title : (linkedInfo ? linkedInfo.label : '');
  document.getElementById('reminder-message').value = reminder ? reminder.message : '';

  const defaultDate = reminder ? reminder.datetime : toDatetimeLocalValue(roundToNextQuarterHour(new Date()));
  document.getElementById('reminder-datetime').value = defaultDate;

  const repeat = reminder ? reminder.repeat : 'none';
  document.querySelectorAll('#reminder-repeat-segmented .segment').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.value === repeat);
  });

  const linkedType = reminder ? reminder.linkedType : (linkedInfo ? linkedInfo.type : 'none');
  const linkedId = reminder ? reminder.linkedId : (linkedInfo ? linkedInfo.id : null);
  document.getElementById('reminder-linked-type').value = linkedType;
  document.getElementById('reminder-linked-id').value = linkedId ?? '';

  const linkedBadge = document.getElementById('reminder-linked-badge');
  if (linkedType !== 'none') {
    const label = linkedInfo ? linkedInfo.label : await getLinkedLabel(linkedType, linkedId);
    linkedBadge.textContent = `${linkedTypeIcon(linkedType)} Привязано к: ${label}`;
    linkedBadge.classList.remove('hidden');
  } else {
    linkedBadge.classList.add('hidden');
  }

  openModal('modal-reminder');
}

function roundToNextQuarterHour(date) {
  const d = new Date(date);
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
  return d;
}

function linkedTypeIcon(type) {
  if (type === 'habit') return '✅';
  if (type === 'goal') return '🎯';
  if (type === 'transaction') return '💰';
  return '🔔';
}

async function getLinkedLabel(type, id) {
  if (!id) return '';
  if (type === 'habit') { const h = await HabitsAPI.getById(id); return h ? h.name : ''; }
  if (type === 'goal') { const g = await GoalsAPI.getById(id); return g ? g.title : ''; }
  if (type === 'transaction') { const t = await dbGet(STORES.TRANSACTIONS, id); return t ? t.category : ''; }
  return '';
}

async function saveReminderForm(e) {
  e.preventDefault();
  const id = document.getElementById('reminder-id').value;
  const repeat = document.querySelector('#reminder-repeat-segmented .segment.active').dataset.value;
  const data = {
    title: document.getElementById('reminder-title').value.trim(),
    message: document.getElementById('reminder-message').value.trim(),
    datetime: document.getElementById('reminder-datetime').value,
    repeat,
    linkedType: document.getElementById('reminder-linked-type').value || 'none',
    linkedId: document.getElementById('reminder-linked-id').value ? Number(document.getElementById('reminder-linked-id').value) : null,
  };
  if (!data.title || !data.datetime) return;

  if (notificationPermission === 'default') {
    await requestNotificationPermission();
  }

  if (id) {
    await RemindersAPI.update(Number(id), { ...data, active: true, lastFiredAt: null });
    showToast('Напоминание обновлено');
  } else {
    await RemindersAPI.create(data);
    showToast('Напоминание создано');
  }
  closeModal();
  checkDueReminders();
  if (state.currentView === 'calendar') renderCalendarView();
  refreshRemindersListIfOpen();
}

async function deleteCurrentReminder() {
  const id = Number(document.getElementById('reminder-id').value);
  if (!id) return;
  if (!confirm('Удалить это напоминание?')) return;
  await RemindersAPI.remove(id);
  closeModal();
  showToast('Напоминание удалено');
  if (state.currentView === 'calendar') renderCalendarView();
  refreshRemindersListIfOpen();
}

/* ==========================================================================
   Список всех напоминаний (открывается по иконке 🔔 в верхней панели)
   ========================================================================== */

function refreshRemindersListIfOpen() {
  const modal = document.getElementById('modal-reminders-list');
  if (!modal.classList.contains('hidden')) renderRemindersList();
}

async function openRemindersListModal() {
  updateNotificationBanner();
  await renderRemindersList();
  openModal('modal-reminders-list');
}

async function renderRemindersList() {
  const reminders = await RemindersAPI.getAll();
  const listEl = document.getElementById('reminders-list');
  const emptyEl = document.getElementById('reminders-empty');
  listEl.innerHTML = '';

  if (reminders.length === 0) {
    emptyEl.classList.remove('hidden');
    return;
  }
  emptyEl.classList.add('hidden');

  // Ближайшие сверху
  const withNext = reminders.map((r) => {
    const next = r.active ? getReminderOccurrencesInRange(r, new Date(), new Date(Date.now() + 400 * 86400000))[0] : null;
    return { r, next };
  });
  withNext.sort((a, b) => {
    if (a.r.active !== b.r.active) return a.r.active ? -1 : 1;
    if (a.next && b.next) return a.next - b.next;
    return 0;
  });

  for (const { r, next } of withNext) {
    const card = document.createElement('div');
    card.className = 'reminder-card' + (r.active ? '' : ' inactive');
    const dt = new Date(r.datetime);
    const dateLabel = next ? next : dt;
    card.innerHTML = `
      <div class="reminder-icon">${linkedTypeIcon(r.linkedType)}</div>
      <div class="reminder-info">
        <div class="reminder-title">${escapeHtml(r.title)}</div>
        <div class="reminder-meta">
          ${formatDateDisplay(formatDate(dateLabel))} в ${pad2(dateLabel.getHours())}:${pad2(dateLabel.getMinutes())}
          · ${REPEAT_LABELS[r.repeat]}
          ${!r.active ? ' · выполнено' : ''}
        </div>
      </div>
      <label class="reminder-toggle">
        <input type="checkbox" ${r.active ? 'checked' : ''} />
        <span class="toggle-track"><span class="toggle-thumb"></span></span>
      </label>
    `;
    card.querySelector('.reminder-info').addEventListener('click', () => openReminderForm(r));
    card.querySelector('.reminder-toggle input').addEventListener('change', async (e) => {
      e.stopPropagation();
      await RemindersAPI.update(r.id, { active: e.target.checked, lastFiredAt: e.target.checked ? null : r.lastFiredAt });
      renderRemindersList();
    });
    listEl.appendChild(card);
  }
}

/* ==========================================================================
   Инициализация модуля напоминаний (вызывается из app.js при старте)
   ========================================================================== */

function initReminders() {
  updateNotificationBanner();
  startReminderChecks();

  document.getElementById('bell-btn').addEventListener('click', openRemindersListModal);
  document.getElementById('add-reminder-btn').addEventListener('click', () => openReminderForm());
  document.getElementById('reminder-form').addEventListener('submit', saveReminderForm);
  document.getElementById('reminder-delete-btn').addEventListener('click', deleteCurrentReminder);
  document.querySelectorAll('#reminder-repeat-segmented .segment').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('#reminder-repeat-segmented .segment').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
    });
  });

  const bannerBtn = document.querySelector('#notification-permission-banner .banner-btn');
  if (bannerBtn) bannerBtn.addEventListener('click', requestNotificationPermission);

  document.getElementById('reminder-popup-dismiss').addEventListener('click', () => {
    document.getElementById('reminder-popup-overlay').classList.add('hidden');
  });
}
