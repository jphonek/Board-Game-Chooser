export const SHEET_ID = "1JVJlhg5NDrGmB638MyGaSsYAcNHw78SPX4GDfqDMhfQ";
export const APPS_SCRIPT_URL =
  "https://script.google.com/macros/s/AKfycbxhIBelpVY7UOskKFCaHUwk7T_JhPtFEaE6HvKkgfYM998vVmKbT1yIIH_Sw-gq69fKvg/exec";
export const SHEET_VIEW_URL = `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit`;

export function formatSheetDate(date) {
  return `${date.getMonth() + 1}/${date.getDate()}/${date.getFullYear()}`;
}

export function sheetDateValuesMatch(expected, actual) {
  const dateKey = (value) => {
    const text = String(value ?? "").trim();
    let match = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (match) return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
    match = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (match) return `${match[3]}-${match[1].padStart(2, "0")}-${match[2].padStart(2, "0")}`;
    const date = new Date(text);
    if (Number.isNaN(date.getTime())) return null;
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  };
  return dateKey(expected) !== null && dateKey(expected) === dateKey(actual);
}

export async function sendSheetWrite(payload) {
  await fetch(APPS_SCRIPT_URL, {
    method: "POST",
    mode: "no-cors",
    headers: { "Content-Type": "text/plain;charset=utf-8" },
    body: JSON.stringify(payload),
  });
}
