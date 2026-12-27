/** Browser storage that keeps working when it is blocked or full */
export function readStore<Value>(key: string): Value | null {
  try {
    return JSON.parse(localStorage.getItem(`fieldnotes.${key}`) ?? "null") as Value | null;
  } catch {
    return null;
  }
}

export function writeStore(key: string, value: unknown) {
  try {
    localStorage.setItem(`fieldnotes.${key}`, JSON.stringify(value));
  } catch { /* the page works without it */ }
}
