/* ==========================================================================
   database.js
   Вся работа с IndexedDB собрана в этом файле.
   Здесь нет ничего связанного с интерфейсом — только хранение данных.
   ========================================================================== */

const DB_NAME = 'LifeTrackerDB';
/* Версия увеличена с 1 до 2, чтобы добавить хранилище напоминаний.
   Существующие данные пользователей (привычки, цели, финансы) не затрагиваются —
   onupgradeneeded ниже создаёт только то, чего ещё нет в базе. */
const DB_VERSION = 2;

/* Названия хранилищ (object stores) */
const STORES = {
  HABITS: 'habits',
  HABIT_LOGS: 'habitLogs',
  GOALS: 'goals',
  SUBTASKS: 'subtasks',
  TRANSACTIONS: 'transactions',
  BUDGETS: 'budgets',
  REMINDERS: 'reminders',
};

/* Ссылка на открытую базу данных (заполняется после initDB) */
let db = null;

/**
 * Открывает (и при необходимости создаёт/обновляет) базу данных.
 * Возвращает Promise, который резолвится готовым объектом базы.
 */
function initDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    // Вызывается только при первом создании базы или при увеличении DB_VERSION
    request.onupgradeneeded = (event) => {
      const database = event.target.result;

      // --- Привычки ---
      if (!database.objectStoreNames.contains(STORES.HABITS)) {
        const habits = database.createObjectStore(STORES.HABITS, {
          keyPath: 'id',
          autoIncrement: true,
        });
        habits.createIndex('archived', 'archived', { unique: false });
        habits.createIndex('category', 'category', { unique: false });
      }

      // --- Отметки выполнения привычек ---
      if (!database.objectStoreNames.contains(STORES.HABIT_LOGS)) {
        const logs = database.createObjectStore(STORES.HABIT_LOGS, {
          keyPath: 'id',
          autoIncrement: true,
        });
        logs.createIndex('habitId', 'habitId', { unique: false });
        logs.createIndex('date', 'date', { unique: false });
        logs.createIndex('habitId_date', ['habitId', 'date'], { unique: true });
      }

      // --- Цели ---
      if (!database.objectStoreNames.contains(STORES.GOALS)) {
        const goals = database.createObjectStore(STORES.GOALS, {
          keyPath: 'id',
          autoIncrement: true,
        });
        goals.createIndex('category', 'category', { unique: false });
        goals.createIndex('completed', 'completed', { unique: false });
      }

      // --- Подзадачи целей ---
      if (!database.objectStoreNames.contains(STORES.SUBTASKS)) {
        const subtasks = database.createObjectStore(STORES.SUBTASKS, {
          keyPath: 'id',
          autoIncrement: true,
        });
        subtasks.createIndex('goalId', 'goalId', { unique: false });
      }

      // --- Финансовые операции ---
      if (!database.objectStoreNames.contains(STORES.TRANSACTIONS)) {
        const tx = database.createObjectStore(STORES.TRANSACTIONS, {
          keyPath: 'id',
          autoIncrement: true,
        });
        tx.createIndex('type', 'type', { unique: false });
        tx.createIndex('category', 'category', { unique: false });
        tx.createIndex('date', 'date', { unique: false });
      }

      // --- Бюджеты по месяцам ---
      if (!database.objectStoreNames.contains(STORES.BUDGETS)) {
        database.createObjectStore(STORES.BUDGETS, { keyPath: 'month' });
      }

      // --- Напоминания ---
      if (!database.objectStoreNames.contains(STORES.REMINDERS)) {
        const reminders = database.createObjectStore(STORES.REMINDERS, {
          keyPath: 'id',
          autoIncrement: true,
        });
        reminders.createIndex('datetime', 'datetime', { unique: false });
        reminders.createIndex('active', 'active', { unique: false });
        reminders.createIndex('linkedType', 'linkedType', { unique: false });
      }
    };

    request.onsuccess = (event) => {
      db = event.target.result;
      resolve(db);
    };

    request.onerror = (event) => {
      console.error('Ошибка открытия базы данных:', event.target.error);
      reject(event.target.error);
    };
  });
}

/* ==========================================================================
   Универсальные вспомогательные функции для работы с любым хранилищем
   ========================================================================== */

/** Открывает транзакцию и возвращает объект хранилища */
function getStore(storeName, mode = 'readonly') {
  const tx = db.transaction(storeName, mode);
  return tx.objectStore(storeName);
}

/** Добавить новую запись. Возвращает Promise с id новой записи */
function dbAdd(storeName, data) {
  return new Promise((resolve, reject) => {
    const store = getStore(storeName, 'readwrite');
    const request = store.add(data);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Обновить (или создать) запись по id */
function dbPut(storeName, data) {
  return new Promise((resolve, reject) => {
    const store = getStore(storeName, 'readwrite');
    const request = store.put(data);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Получить одну запись по ключу */
function dbGet(storeName, key) {
  return new Promise((resolve, reject) => {
    const store = getStore(storeName, 'readonly');
    const request = store.get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Получить все записи из хранилища */
function dbGetAll(storeName) {
  return new Promise((resolve, reject) => {
    const store = getStore(storeName, 'readonly');
    const request = store.getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Получить все записи по значению индекса (например все логи по habitId) */
function dbGetAllByIndex(storeName, indexName, value) {
  return new Promise((resolve, reject) => {
    const store = getStore(storeName, 'readonly');
    const index = store.index(indexName);
    const request = index.getAll(value);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Удалить запись по ключу */
function dbDelete(storeName, key) {
  return new Promise((resolve, reject) => {
    const store = getStore(storeName, 'readwrite');
    const request = store.delete(key);
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

/** Удалить несколько записей по массиву ключей */
async function dbDeleteMany(storeName, keys) {
  for (const key of keys) {
    await dbDelete(storeName, key);
  }
}

/* ==========================================================================
   API: Привычки (Habits)
   ========================================================================== */

const HabitsAPI = {
  async create(habit) {
    const data = {
      name: habit.name,
      description: habit.description || '',
      frequency: habit.frequency, // 'daily' | 'weekly' | 'monthly'
      weekDays: habit.weekDays || [], // для weekly: [1,3,5] (0=вс..6=сб)
      monthDay: habit.monthDay || 1, // для monthly: число месяца
      category: habit.category || 'Общее',
      color: habit.color || '#6750A4',
      icon: habit.icon || '✅',
      archived: false,
      createdAt: new Date().toISOString(),
    };
    return dbAdd(STORES.HABITS, data);
  },

  async update(id, changes) {
    const habit = await dbGet(STORES.HABITS, id);
    if (!habit) throw new Error('Привычка не найдена');
    const updated = { ...habit, ...changes, id };
    return dbPut(STORES.HABITS, updated);
  },

  async remove(id) {
    // Удаляем саму привычку и все её отметки
    const logs = await dbGetAllByIndex(STORES.HABIT_LOGS, 'habitId', id);
    await dbDeleteMany(STORES.HABIT_LOGS, logs.map((l) => l.id));
    return dbDelete(STORES.HABITS, id);
  },

  async getAll() {
    return dbGetAll(STORES.HABITS);
  },

  async getById(id) {
    return dbGet(STORES.HABITS, id);
  },

  /** Поиск по названию + фильтр по категории/частоте */
  async search({ text = '', category = 'all', frequency = 'all', includeArchived = false } = {}) {
    let habits = await dbGetAll(STORES.HABITS);
    if (!includeArchived) habits = habits.filter((h) => !h.archived);
    if (text.trim()) {
      const q = text.trim().toLowerCase();
      habits = habits.filter((h) => h.name.toLowerCase().includes(q));
    }
    if (category !== 'all') habits = habits.filter((h) => h.category === category);
    if (frequency !== 'all') habits = habits.filter((h) => h.frequency === frequency);
    return habits;
  },
};

/* ==========================================================================
   API: Отметки выполнения привычек (HabitLogs)
   ========================================================================== */

const HabitLogsAPI = {
  /** Отметить/снять отметку выполнения привычки за конкретную дату (YYYY-MM-DD) */
  async toggle(habitId, date) {
    const existing = await this.getByHabitAndDate(habitId, date);
    if (existing) {
      await dbDelete(STORES.HABIT_LOGS, existing.id);
      return false; // теперь не выполнено
    } else {
      await dbAdd(STORES.HABIT_LOGS, { habitId, date, completed: true });
      return true; // теперь выполнено
    }
  },

  async getByHabitAndDate(habitId, date) {
    const logs = await dbGetAllByIndex(STORES.HABIT_LOGS, 'habitId', habitId);
    return logs.find((l) => l.date === date) || null;
  },

  async getAllForHabit(habitId) {
    return dbGetAllByIndex(STORES.HABIT_LOGS, 'habitId', habitId);
  },

  async getAll() {
    return dbGetAll(STORES.HABIT_LOGS);
  },
};

/* ==========================================================================
   API: Цели (Goals)
   ========================================================================== */

const GoalsAPI = {
  async create(goal) {
    const data = {
      title: goal.title,
      description: goal.description || '',
      category: goal.category || 'Общее',
      deadline: goal.deadline || null,
      progress: goal.progress || 0,
      completed: false,
      createdAt: new Date().toISOString(),
    };
    return dbAdd(STORES.GOALS, data);
  },

  async update(id, changes) {
    const goal = await dbGet(STORES.GOALS, id);
    if (!goal) throw new Error('Цель не найдена');
    const updated = { ...goal, ...changes, id };
    return dbPut(STORES.GOALS, updated);
  },

  async remove(id) {
    const subtasks = await dbGetAllByIndex(STORES.SUBTASKS, 'goalId', id);
    await dbDeleteMany(STORES.SUBTASKS, subtasks.map((s) => s.id));
    return dbDelete(STORES.GOALS, id);
  },

  async getAll() {
    return dbGetAll(STORES.GOALS);
  },

  async getById(id) {
    return dbGet(STORES.GOALS, id);
  },

  async search({ text = '', category = 'all', status = 'all' } = {}) {
    let goals = await dbGetAll(STORES.GOALS);
    if (text.trim()) {
      const q = text.trim().toLowerCase();
      goals = goals.filter((g) => g.title.toLowerCase().includes(q));
    }
    if (category !== 'all') goals = goals.filter((g) => g.category === category);
    if (status === 'active') goals = goals.filter((g) => !g.completed);
    if (status === 'completed') goals = goals.filter((g) => g.completed);
    return goals;
  },

  /** Пересчитать прогресс цели на основе выполненных подзадач */
  async recalcProgress(goalId) {
    const subtasks = await dbGetAllByIndex(STORES.SUBTASKS, 'goalId', goalId);
    if (subtasks.length === 0) return;
    const done = subtasks.filter((s) => s.completed).length;
    const progress = Math.round((done / subtasks.length) * 100);
    await this.update(goalId, { progress, completed: progress === 100 });
  },
};

/* ==========================================================================
   API: Подзадачи (Subtasks)
   ========================================================================== */

const SubtasksAPI = {
  async create(goalId, title) {
    const data = { goalId, title, completed: false, order: Date.now() };
    const id = await dbAdd(STORES.SUBTASKS, data);
    await GoalsAPI.recalcProgress(goalId);
    return id;
  },

  async toggle(id) {
    const subtask = await dbGet(STORES.SUBTASKS, id);
    subtask.completed = !subtask.completed;
    await dbPut(STORES.SUBTASKS, subtask);
    await GoalsAPI.recalcProgress(subtask.goalId);
  },

  async remove(id) {
    const subtask = await dbGet(STORES.SUBTASKS, id);
    await dbDelete(STORES.SUBTASKS, id);
    if (subtask) await GoalsAPI.recalcProgress(subtask.goalId);
  },

  async getAllForGoal(goalId) {
    const list = await dbGetAllByIndex(STORES.SUBTASKS, 'goalId', goalId);
    return list.sort((a, b) => a.order - b.order);
  },
};

/* ==========================================================================
   API: Финансы (Transactions + Budgets)
   ========================================================================== */

const FinanceAPI = {
  async create(transaction) {
    const data = {
      type: transaction.type, // 'income' | 'expense'
      amount: Number(transaction.amount),
      category: transaction.category || 'Прочее',
      note: transaction.note || '',
      date: transaction.date, // YYYY-MM-DD
      createdAt: new Date().toISOString(),
    };
    return dbAdd(STORES.TRANSACTIONS, data);
  },

  async update(id, changes) {
    const t = await dbGet(STORES.TRANSACTIONS, id);
    if (!t) throw new Error('Операция не найдена');
    const updated = { ...t, ...changes, id };
    return dbPut(STORES.TRANSACTIONS, updated);
  },

  async remove(id) {
    return dbDelete(STORES.TRANSACTIONS, id);
  },

  async getAll() {
    const list = await dbGetAll(STORES.TRANSACTIONS);
    return list.sort((a, b) => (a.date < b.date ? 1 : -1));
  },

  async search({ text = '', type = 'all', category = 'all', month = null } = {}) {
    let list = await this.getAll();
    if (text.trim()) {
      const q = text.trim().toLowerCase();
      list = list.filter((t) => t.note.toLowerCase().includes(q) || t.category.toLowerCase().includes(q));
    }
    if (type !== 'all') list = list.filter((t) => t.type === type);
    if (category !== 'all') list = list.filter((t) => t.category === category);
    if (month) list = list.filter((t) => t.date.startsWith(month));
    return list;
  },

  async getForMonth(month) {
    // month = 'YYYY-MM'
    const list = await this.getAll();
    return list.filter((t) => t.date.startsWith(month));
  },

  /* --- Бюджеты --- */
  async setBudget(month, amount) {
    return dbPut(STORES.BUDGETS, { month, amount: Number(amount) });
  },

  async getBudget(month) {
    return dbGet(STORES.BUDGETS, month);
  },
};

/* ==========================================================================
   API: Напоминания (Reminders)
   ========================================================================== */

const RemindersAPI = {
  /**
   * data.datetime — строка вида 'YYYY-MM-DDTHH:MM' (значение <input type="datetime-local">)
   * data.repeat — 'none' | 'daily' | 'weekly' | 'monthly'
   * data.linkedType — 'none' | 'habit' | 'goal' | 'transaction'
   * data.linkedId — id связанной записи или null
   */
  async create(data) {
    const reminder = {
      title: data.title,
      message: data.message || '',
      datetime: data.datetime,
      repeat: data.repeat || 'none',
      linkedType: data.linkedType || 'none',
      linkedId: data.linkedId || null,
      active: true,
      lastFiredAt: null,
      createdAt: new Date().toISOString(),
    };
    return dbAdd(STORES.REMINDERS, reminder);
  },

  async update(id, changes) {
    const reminder = await dbGet(STORES.REMINDERS, id);
    if (!reminder) throw new Error('Напоминание не найдено');
    const updated = { ...reminder, ...changes, id };
    return dbPut(STORES.REMINDERS, updated);
  },

  async remove(id) {
    return dbDelete(STORES.REMINDERS, id);
  },

  async getAll() {
    return dbGetAll(STORES.REMINDERS);
  },

  async getById(id) {
    return dbGet(STORES.REMINDERS, id);
  },

  /** Все напоминания, привязанные к конкретной привычке/цели/операции */
  async getForLinked(linkedType, linkedId) {
    const all = await dbGetAll(STORES.REMINDERS);
    return all.filter((r) => r.linkedType === linkedType && r.linkedId === linkedId);
  },
};

/* ==========================================================================
   Экспорт / импорт всей базы (резервная копия в JSON)
   ========================================================================== */

const BackupAPI = {
  async exportAll() {
    const [habits, habitLogs, goals, subtasks, transactions, budgets, reminders] = await Promise.all([
      dbGetAll(STORES.HABITS),
      dbGetAll(STORES.HABIT_LOGS),
      dbGetAll(STORES.GOALS),
      dbGetAll(STORES.SUBTASKS),
      dbGetAll(STORES.TRANSACTIONS),
      dbGetAll(STORES.BUDGETS),
      dbGetAll(STORES.REMINDERS),
    ]);
    return { habits, habitLogs, goals, subtasks, transactions, budgets, reminders, exportedAt: new Date().toISOString() };
  },

  async importAll(data) {
    const clearAndFill = async (storeName, items) => {
      const store = getStore(storeName, 'readwrite');
      await new Promise((resolve, reject) => {
        const req = store.clear();
        req.onsuccess = resolve;
        req.onerror = () => reject(req.error);
      });
      for (const item of items || []) {
        await dbPut(storeName, item);
      }
    };
    await clearAndFill(STORES.HABITS, data.habits);
    await clearAndFill(STORES.HABIT_LOGS, data.habitLogs);
    await clearAndFill(STORES.GOALS, data.goals);
    await clearAndFill(STORES.SUBTASKS, data.subtasks);
    await clearAndFill(STORES.TRANSACTIONS, data.transactions);
    await clearAndFill(STORES.BUDGETS, data.budgets);
    await clearAndFill(STORES.REMINDERS, data.reminders);
  },
};
