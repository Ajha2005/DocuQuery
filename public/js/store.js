// Documents opened in this browser: the PDF and its questions, in IndexedDB.
// The server keeps only text, so this is what lets a document be reopened.

let opening;

function database() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open("docuquery", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("docs", { keyPath: "id" });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return opening;
}

async function run(mode, action) {
  const db = await database();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("docs", mode);
    const request = action(transaction.objectStore("docs"));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onerror = transaction.onabort = () => reject(transaction.error);
  });
}

// Storage can be blocked or full (private windows, for example). The app still
// works for the current visit, so failures are logged and not shown.
async function attempt(promise, fallback) {
  try {
    return await promise;
  } catch (error) {
    console.warn("Browser storage is unavailable:", error);
    return fallback;
  }
}

export const saveDoc = doc => attempt(run("readwrite", s => s.put(doc)));
export const loadDoc = id => attempt(run("readonly", s => s.get(id)));
export const removeDoc = id => attempt(run("readwrite", s => s.delete(id)));
export const listDocs = async () =>
  (await attempt(run("readonly", s => s.getAll()), [])).sort((a, b) => b.openedAt - a.openedAt);
