export const goalCategories = ["Education", "Career", "Health & Fitness", "Personal Development", "Finance", "Other"];
export const maxGoalCategoryLength = 80;

export function normalizeGoalCategory(value) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

function categoryKey(value) {
  return normalizeGoalCategory(value).toLowerCase();
}

const builtInKeys = new Set(goalCategories.map(categoryKey));

export function validGoalCategoryName(value) {
  const name = normalizeGoalCategory(value);
  return name.length > 0 && name.length <= maxGoalCategoryLength;
}

export function validCustomGoalCategories(categories) {
  if (!Array.isArray(categories)) return false;
  const keys = categories.map(categoryKey);
  return categories.every(validGoalCategoryName) &&
    keys.every((key) => !builtInKeys.has(key)) &&
    new Set(keys).size === keys.length;
}

export function readGoalCategoryData(custom, goals) {
  const names = new Map(goalCategories.map((category) => [categoryKey(category), category]));
  function addName(value) {
    const name = normalizeGoalCategory(value);
    const key = categoryKey(name);
    if (validGoalCategoryName(name) && !names.has(key)) names.set(key, name);
    return names.get(key) ?? "Other";
  }

  if (Array.isArray(custom)) custom.forEach(addName);
  // Recover category names from goals when an older or partial backup lacks the list.
  const categorizedGoals = goals.map((goal) => {
    const category = addName(goal.category);
    return category === goal.category ? goal : { ...goal, category };
  });

  return {
    customGoalCategories: [...names.values()].slice(goalCategories.length),
    goals: categorizedGoals,
  };
}

export function saveCustomGoalCategory(data, value, previous = "") {
  const name = normalizeGoalCategory(value);
  if (!validGoalCategoryName(name)) {
    throw new Error(`Enter a category name with 1–${maxGoalCategoryLength} characters.`);
  }

  const { customGoalCategories, goals } = data;
  if (previous && !customGoalCategories.includes(previous)) {
    throw new Error("This custom category is no longer available.");
  }

  const key = categoryKey(name);
  if (builtInKeys.has(key) || customGoalCategories.some((category) => category !== previous && categoryKey(category) === key)) {
    throw new Error("A category with this name already exists.");
  }

  return {
    customGoalCategories: previous
      ? customGoalCategories.map((category) => category === previous ? name : category)
      : [...customGoalCategories, name],
    goals: previous
      ? goals.map((goal) => goal.category === previous ? { ...goal, category: name } : goal)
      : goals,
  };
}

export function deleteCustomGoalCategory(data, category, replacement) {
  const { customGoalCategories, goals } = data;
  if (!customGoalCategories.includes(category)) {
    throw new Error("Only custom categories can be deleted.");
  }

  const remaining = customGoalCategories.filter((name) => name !== category);
  const assigned = goals.some((goal) => goal.category === category);
  if (assigned && ![...goalCategories, ...remaining].includes(replacement)) {
    throw new Error("Choose another category for the affected goals.");
  }

  return {
    customGoalCategories: remaining,
    goals: goals.map((goal) => goal.category === category ? { ...goal, category: replacement } : goal),
  };
}
