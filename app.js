const STORAGE_KEY = "daymark-habits-v1";
const symbols = {
  Wellness: "♥",
  Learning: "↗",
  Mindfulness: "◉",
  Personal: "✦",
};

const elements = {
  todayLabel: document.querySelector("#today-label"),
  streakCount: document.querySelector("#streak-count"),
  completedCount: document.querySelector("#completed-count"),
  totalCount: document.querySelector("#total-count"),
  progressPercent: document.querySelector("#progress-percent"),
  progressBar: document.querySelector("#progress-bar"),
  progressFill: document.querySelector("#progress-fill"),
  weekStrip: document.querySelector("#week-strip"),
  weekSummary: document.querySelector("#week-summary"),
  habitList: document.querySelector("#habit-list"),
  habitForm: document.querySelector("#habit-form"),
  habitName: document.querySelector("#habit-name"),
  habitCategory: document.querySelector("#habit-category"),
  openFormButton: document.querySelector("#open-form-button"),
  cancelFormButton: document.querySelector("#cancel-form-button"),
  emptyAddButton: document.querySelector("#empty-add-button"),
  mobileDock: document.querySelector("#mobile-dock"),
  mobileCompletion: document.querySelector("#mobile-completion"),
  mobileAddButton: document.querySelector("#mobile-add-button"),
  emptyState: document.querySelector("#empty-state"),
  notice: document.querySelector("#notice"),
};

function dateKey(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function loadHabits() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    if (!Array.isArray(saved)) throw new Error("Saved habit data is invalid.");
    return saved.filter((habit) =>
      habit &&
      typeof habit.id === "string" &&
      typeof habit.name === "string" &&
      typeof habit.category === "string" &&
      Array.isArray(habit.completedDates),
    );
  } catch (error) {
    elements.notice.textContent = "Could not load saved habits. Your browser storage may be unavailable.";
    console.error("Daymark could not load saved habits:", error);
    return [];
  }
}

let habits = loadHabits();

function saveHabits() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(habits));
    return true;
  } catch (error) {
    elements.notice.textContent = "Couldn't save changes. Check your browser storage settings.";
    console.error("Daymark could not save habits:", error);
    return false;
  }
}

function hasCompleted(habit, key) {
  return habit.completedDates.includes(key);
}

function currentStreak(habit) {
  const dates = new Set(habit.completedDates);
  const cursor = new Date();
  if (!dates.has(dateKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (dates.has(dateKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function renderWeek() {
  const today = new Date();
  const days = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = new Date(today);
    date.setDate(today.getDate() - offset);
    const key = dateKey(date);
    const completed = habits.filter((habit) => hasCompleted(habit, key)).length;
    days.push({ date, key, completed, today: offset === 0 });
  }
  elements.weekStrip.replaceChildren();
  for (const day of days) {
    const cell = document.createElement("div");
    cell.className = `day-cell${day.today ? " is-today" : ""}`;
    const name = document.createElement("span");
    name.className = "day-name";
    name.textContent = new Intl.DateTimeFormat(undefined, { weekday: "short" }).format(day.date);
    const number = document.createElement("span");
    number.className = "day-number";
    number.textContent = day.date.getDate();
    const dot = document.createElement("span");
    dot.className = `day-dot${day.completed ? " has-progress" : ""}`;
    dot.setAttribute("aria-label", `${day.completed} habits completed`);
    cell.append(name, number, dot);
    elements.weekStrip.append(cell);
  }
  const count = days.reduce((sum, day) => sum + day.completed, 0);
  elements.weekSummary.textContent = `${count} ${count === 1 ? "completion" : "completions"}`;
}

function render() {
  const today = dateKey(new Date());
  const completed = habits.filter((habit) => hasCompleted(habit, today)).length;
  const percent = habits.length ? Math.round((completed / habits.length) * 100) : 0;
  const streak = habits.reduce((best, habit) => Math.max(best, currentStreak(habit)), 0);

  elements.mobileDock.hidden = !elements.habitForm.hidden;
  elements.todayLabel.textContent = new Intl.DateTimeFormat(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());
  elements.completedCount.textContent = completed;
  elements.totalCount.textContent = habits.length;
  elements.mobileCompletion.textContent = `${completed}/${habits.length}`;
  elements.progressPercent.textContent = `${percent}%`;
  elements.progressBar.setAttribute("aria-valuenow", String(percent));
  elements.progressFill.style.width = `${percent}%`;
  elements.streakCount.textContent = `${streak} ${streak === 1 ? "day" : "days"}`;

  elements.habitList.replaceChildren();
  elements.emptyState.hidden = habits.length > 0;
  for (const habit of habits) {
    const done = hasCompleted(habit, today);
    const card = document.createElement("article");
    card.className = "habit-card";

    const main = document.createElement("div");
    main.className = "habit-main";
    const symbol = document.createElement("span");
    symbol.className = "habit-symbol";
    symbol.setAttribute("aria-hidden", "true");
    symbol.textContent = symbols[habit.category] || symbols.Personal;
    const details = document.createElement("div");
    details.className = "habit-details";
    const title = document.createElement("h3");
    title.textContent = habit.name;
    const category = document.createElement("p");
    category.textContent = habit.category;
    details.append(title, category);
    main.append(symbol, details);

    const actions = document.createElement("div");
    actions.className = "habit-actions";
    const streakLabel = document.createElement("span");
    streakLabel.className = "habit-streak";
    const habitStreak = currentStreak(habit);
    streakLabel.textContent = habitStreak ? `✦ ${habitStreak} day streak` : "Start today";
    const check = document.createElement("button");
    check.className = `check-button${done ? " is-complete" : ""}`;
    check.type = "button";
    check.textContent = "✓";
    check.setAttribute("aria-label", `${done ? "Mark incomplete" : "Mark complete"}: ${habit.name}`);
    check.setAttribute("aria-pressed", String(done));
    check.addEventListener("click", () => toggleHabit(habit.id));
    const remove = document.createElement("button");
    remove.className = "delete-button";
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Delete habit: ${habit.name}`);
    remove.addEventListener("click", () => deleteHabit(habit.id));
    actions.append(streakLabel, check, remove);
    card.append(main, actions);
    elements.habitList.append(card);
  }
  renderWeek();
}

function toggleHabit(id) {
  const habit = habits.find((item) => item.id === id);
  if (!habit) return;
  const today = dateKey(new Date());
  const previous = [...habit.completedDates];
  habit.completedDates = hasCompleted(habit, today)
    ? habit.completedDates.filter((key) => key !== today)
    : [...habit.completedDates, today];
  if (saveHabits()) {
    elements.notice.textContent = "";
    render();
  } else {
    habit.completedDates = previous;
  }
}

function deleteHabit(id) {
  const previous = habits;
  habits = habits.filter((habit) => habit.id !== id);
  if (saveHabits()) {
    elements.notice.textContent = "Habit removed.";
    render();
  } else {
    habits = previous;
  }
}

function showForm() {
  elements.habitForm.hidden = false;
  elements.mobileDock.hidden = true;
  elements.habitName.focus();
}

function hideForm() {
  elements.habitForm.reset();
  elements.habitForm.hidden = true;
  elements.mobileDock.hidden = false;
}

elements.openFormButton.addEventListener("click", showForm);
elements.emptyAddButton.addEventListener("click", showForm);
elements.mobileAddButton.addEventListener("click", showForm);
elements.cancelFormButton.addEventListener("click", hideForm);
elements.habitForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = elements.habitName.value.trim();
  if (!name) return elements.habitName.focus();
  habits.push({
    id: crypto.randomUUID(),
    name,
    category: elements.habitCategory.value,
    completedDates: [],
  });
  if (saveHabits()) {
    hideForm();
    elements.notice.textContent = "Habit added. Make today count!";
    render();
  } else {
    habits.pop();
  }
});

render();
