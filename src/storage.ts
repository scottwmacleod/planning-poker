type StorageName = "localStorage" | "sessionStorage";

function unlessBlocked<Result>(access: () => Result): Result | null {
  try {
    return access();
  } catch {
    return null;
  }
}

export function readStored(storage: StorageName, key: string): string | null {
  return unlessBlocked(() => globalThis[storage].getItem(key));
}

export function writeStored(storage: StorageName, key: string, value: string): void {
  unlessBlocked(() => {
    globalThis[storage].setItem(key, value);
  });
}
