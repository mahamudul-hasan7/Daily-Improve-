import { firebaseConfig } from "./firebase-config.js";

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
  accountLabel: document.querySelector("#account-label"),
  googleSignInButton: document.querySelector("#google-signin-button"),
  googleSignOutButton: document.querySelector("#google-signout-button"),
  mergeDialog: document.querySelector("#merge-dialog"),
  mergeDataButton: document.querySelector("#merge-data-button"),
  useCloudButton: document.querySelector("#use-cloud-button"),
  savingNote: document.querySelector("#saving-note"),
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

function loadHabits(key = STORAGE_KEY) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "[]");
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
let activeUser = null;
let firebaseServices = null;
let unsubscribeCloud = null;
let authGeneration = 0;
const pendingCloudChanges = new Map();

function saveHabits() {
  try {
    const key = activeUser ? `${STORAGE_KEY}:user:${activeUser.uid}` : STORAGE_KEY;
    localStorage.setItem(key, JSON.stringify(habits));
    return true;
  } catch (error) {
    elements.notice.textContent = "Couldn't save changes. Check your browser storage settings.";
    console.error("Daymark could not save habits:", error);
    return false;
  }
}

function accountStorageKey(uid) {
  return `${STORAGE_KEY}:user:${uid}`;
}

function sameHabitSets(first, second) {
  const normalize = (list) => list
    .map((habit) => ({
      id: habit.id,
      name: habit.name,
      category: habit.category,
      completedDates: [...habit.completedDates].sort(),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  return JSON.stringify(normalize(first)) === JSON.stringify(normalize(second));
}

function mergeHabitSets(localHabits, cloudHabits) {
  const merged = new Map(
    cloudHabits.map((habit) => [
      habit.id,
      { ...habit, completedDates: [...new Set(habit.completedDates)] },
    ]),
  );
  for (const localHabit of localHabits) {
    const cloudHabit = merged.get(localHabit.id);
    if (!cloudHabit) {
      merged.set(localHabit.id, {
        ...localHabit,
        completedDates: [...new Set(localHabit.completedDates)],
      });
      continue;
    }
    cloudHabit.completedDates = [
      ...new Set([...cloudHabit.completedDates, ...localHabit.completedDates]),
    ];
  }
  return [...merged.values()];
}

function withPendingChanges(cloudHabits) {
  const merged = new Map(cloudHabits.map((habit) => [habit.id, habit]));
  for (const [id, change] of pendingCloudChanges) {
    if (change.type === "delete") merged.delete(id);
    else merged.set(id, change.habit);
  }
  return [...merged.values()];
}

function setAccountUi(user) {
  const signedIn = Boolean(user);
  elements.googleSignInButton.hidden = signedIn;
  elements.googleSignOutButton.hidden = !signedIn;
  elements.accountLabel.textContent = signedIn
    ? `Google · ${user.displayName || user.email || "signed in"}`
    : "Local save";
  elements.savingNote.textContent = signedIn
    ? "Synced to your Google account."
    : "Your habits stay on this device.";
}

function chooseMerge() {
  return new Promise((resolve) => {
    const finish = (merge) => {
      elements.mergeDialog.close();
      resolve(merge);
    };
    elements.mergeDataButton.addEventListener("click", () => finish(true), { once: true });
    elements.useCloudButton.addEventListener("click", () => finish(false), { once: true });
    elements.mergeDialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      finish(false);
    }, { once: true });
    elements.mergeDialog.showModal();
  });
}

function syncErrorMessage(error) {
  if (error.code === "auth/unauthorized-domain") {
    return `Add ${window.location.hostname} to Firebase Authentication's authorized domains.`;
  }
  if (error.code === "auth/operation-not-allowed") {
    return "Enable Google in Firebase Authentication sign-in providers.";
  }
  return error.message || "Cloud sync failed. Your changes are still saved on this device.";
}

async function commitCloudChange(id, change) {
  if (!firebaseServices || !activeUser) return;
  const uid = activeUser.uid;
  try {
    if (change.type === "delete") await firebaseServices.deleteHabit(uid, id);
    else await firebaseServices.saveHabit(uid, change.habit);
    if (pendingCloudChanges.get(id) === change) pendingCloudChanges.delete(id);
  } catch (error) {
    elements.notice.textContent = `Saved on this device, but Google sync failed: ${syncErrorMessage(error)}`;
    console.error("Daymark could not sync a habit:", error);
  }
}

function queueCloudChange(id, type, habit = null) {
  if (!activeUser || !firebaseServices) return;
  const previous = pendingCloudChanges.get(id);
  const change = {
    version: (previous?.version || 0) + 1,
    type,
    habit: habit ? { ...habit, completedDates: [...habit.completedDates] } : null,
  };
  pendingCloudChanges.set(id, change);
  void commitCloudChange(id, change);
}

async function handleAuthState(user) {
  const generation = ++authGeneration;
  unsubscribeCloud?.();
  unsubscribeCloud = null;
  pendingCloudChanges.clear();

  if (!user) {
    activeUser = null;
    habits = loadHabits();
    setAccountUi(null);
    elements.notice.textContent = "";
    render();
    return;
  }

  activeUser = user;
  habits = loadHabits(accountStorageKey(user.uid));
  setAccountUi(user);
  elements.notice.textContent = "Loading your Google-saved habits…";
  render();

  try {
    const cloudHabits = await firebaseServices.loadHabits(user.uid);
    if (generation !== authGeneration) return;

    const accountHabits = loadHabits(accountStorageKey(user.uid));
    const guestHabits = loadHabits();
    const localHabits = accountHabits.length ? accountHabits : guestHabits;
    let selectedHabits = cloudHabits;
    let shouldSyncLocal = false;

    if (!cloudHabits.length && localHabits.length) {
      selectedHabits = localHabits;
      shouldSyncLocal = true;
    } else if (cloudHabits.length && localHabits.length && !sameHabitSets(cloudHabits, localHabits)) {
      const merge = await chooseMerge();
      if (generation !== authGeneration) return;
      if (merge) {
        selectedHabits = mergeHabitSets(localHabits, cloudHabits);
        shouldSyncLocal = true;
      }
    }

    habits = selectedHabits;
    saveHabits();
    render();

    if (shouldSyncLocal) {
      const cloudById = new Map(cloudHabits.map((habit) => [habit.id, habit]));
      for (const habit of selectedHabits) {
        if (!sameHabitSets([habit], cloudById.has(habit.id) ? [cloudById.get(habit.id)] : [])) {
          queueCloudChange(habit.id, "save", habit);
        }
      }
      if (!accountHabits.length && guestHabits.length) {
        localStorage.removeItem(STORAGE_KEY);
      }
    }

    unsubscribeCloud = firebaseServices.watchHabits(
      user.uid,
      (remoteHabits) => {
        if (generation !== authGeneration) return;
        const latestHabits = withPendingChanges(remoteHabits);
        if (sameHabitSets(habits, latestHabits)) return;
        habits = latestHabits;
        saveHabits();
        render();
      },
      (error) => {
        elements.notice.textContent = `Google sync stopped: ${syncErrorMessage(error)}`;
        console.error("Daymark could not watch cloud habits:", error);
      },
    );
    elements.notice.textContent = "Your habits are syncing with Google.";
  } catch (error) {
    if (generation !== authGeneration) return;
    elements.notice.textContent = `Could not load Google data: ${syncErrorMessage(error)}`;
    console.error("Daymark could not load cloud habits:", error);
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
    queueCloudChange(habit.id, "save", habit);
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
    queueCloudChange(id, "delete");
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
  const habit = {
    id: crypto.randomUUID(),
    name,
    category: elements.habitCategory.value,
    completedDates: [],
  };
  habits.push(habit);
  if (saveHabits()) {
    hideForm();
    elements.notice.textContent = "Habit added. Make today count!";
    queueCloudChange(habit.id, "save", habit);
    render();
  } else {
    habits.pop();
  }
});

function hasFirebaseConfig() {
  return ["apiKey", "authDomain", "projectId", "appId"].every((key) => {
    const value = firebaseConfig[key];
    return typeof value === "string" && value.trim().length > 0;
  });
}

elements.googleSignInButton.addEventListener("click", async () => {
  if (!firebaseServices) {
    elements.notice.textContent = hasFirebaseConfig()
      ? "Firebase could not be initialized. Check your internet connection and setup."
      : "Google sign-in needs Firebase setup. Follow the setup steps in README.";
    return;
  }
  elements.googleSignInButton.disabled = true;
  try {
    await firebaseServices.signIn();
  } catch (error) {
    if (error.code !== "auth/popup-closed-by-user") {
      elements.notice.textContent = `Google sign-in failed: ${syncErrorMessage(error)}`;
      console.error("Daymark Google sign-in failed:", error);
    }
  } finally {
    elements.googleSignInButton.disabled = false;
  }
});

elements.googleSignOutButton.addEventListener("click", async () => {
  try {
    await firebaseServices.signOut();
  } catch (error) {
    elements.notice.textContent = `Could not sign out: ${syncErrorMessage(error)}`;
    console.error("Daymark sign-out failed:", error);
  }
});

window.addEventListener("online", () => {
  for (const [id, change] of pendingCloudChanges) {
    void commitCloudChange(id, change);
  }
});

render();

if (hasFirebaseConfig()) {
  import("./firebase-sync.js")
    .then(({ createFirebaseServices }) => {
      firebaseServices = createFirebaseServices(firebaseConfig);
      firebaseServices.observeAuth(handleAuthState, (error) => {
        elements.notice.textContent = `Authentication error: ${syncErrorMessage(error)}`;
        console.error("Daymark authentication state failed:", error);
      });
    })
    .catch((error) => {
      elements.accountLabel.textContent = "Google sync unavailable";
      elements.notice.textContent = `Could not load Firebase. Check your internet connection: ${error.message}`;
      console.error("Daymark Firebase initialization failed:", error);
    });
} else {
  elements.accountLabel.textContent = "Local save · setup needed";
}
