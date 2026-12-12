// The shelf belongs to this device. Keep the original bytes separate from the list of covers.
function transaction(write, action) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open("musecanto.epubs", 1);
    open.onupgradeneeded = () => {
      for (const name of ["books", "files"]) open.result.createObjectStore(name);
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      const tx = db.transaction(["books", "files"], write ? "readwrite" : "readonly");
      db.close();
      tx.onabort = () => reject(tx.error);
      try {
        const result = action(tx.objectStore("books"), tx.objectStore("files"));
        tx.oncomplete = () => resolve(result?.result);
      } catch (error) {
        tx.abort();
        reject(error);
      }
    };
  });
}
const positionKey = (id) => "musecanto.reading." + id;
export function position(id) {
  return (
    JSON.parse(localStorage.getItem(positionKey(id)) || "null") || {
      index: 0,
      ratio: 0,
      percent: 0,
      marks: [],
    }
  );
}
export function remember(id, state) {
  localStorage.setItem(positionKey(id), JSON.stringify({ ...state, updated: Date.now() }));
}
export async function listBooks() {
  const books = await transaction(false, (store) => store.getAll());
  return books
    .map((book) => ({ ...book, ...position(book.id) }))
    .sort((a, b) => b.updated - a.updated);
}
export const readBook = (id) => transaction(false, (_, files) => files.get(id));
export function storeBook(book, file) {
  return transaction(true, (books, files) => {
    books.put({ ...book, updated: Date.now() }, book.id);
    files.put(file, book.id);
  });
}
export async function removeBook(id) {
  await transaction(true, (books, files) => {
    books.delete(id);
    files.delete(id);
  });
  localStorage.removeItem(positionKey(id));
}
