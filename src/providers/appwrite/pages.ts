import { AppwriteException, Query } from "node-appwrite";

// Appwrite returns 25 items unless asked for more.
export const PAGE_SIZE = 100;

// How often a listing starts over because the item its cursor names was deleted between two pages.
const ATTEMPTS = 3;

type Identified = { $id: string };

// Every item of an Appwrite list, read a page at a time with a cursor. `max` stops after that many items.
export async function listAll<T extends Identified>(page: (queries: string[]) => Promise<T[]>, queries: string[] = [], max = Infinity) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await readPages(page, queries, max);
    } catch (error) {
      // An agent's presence goes the moment its process exits, so this happens on a busy bus.
      const gone = error instanceof AppwriteException && error.type === "general_cursor_not_found";
      if (!gone || attempt === ATTEMPTS) throw error;
    }
  }
}

async function readPages<T extends Identified>(page: (queries: string[]) => Promise<T[]>, queries: string[], max: number) {
  const found = new Map<string, T>();
  let cursor: string | undefined;
  while (true) {
    const after = cursor ? [Query.cursorAfter(cursor)] : [];
    const items = await page([...queries, Query.limit(PAGE_SIZE), ...after]);
    const before = found.size;
    for (const item of items) found.set(item.$id, item);
    // A short page is the last one. A page with nothing new would be asked for again and again.
    if (items.length < PAGE_SIZE || found.size === before || found.size >= max) return [...found.values()].slice(0, max);
    cursor = items.at(-1)!.$id;
  }
}
