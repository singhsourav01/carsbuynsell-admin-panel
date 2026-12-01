import AsyncStorage from "@react-native-async-storage/async-storage";

const KEY = "claimed_buynow_listing_ids";
const claimed = new Set<string>();
let loaded: Promise<void> | null = null;

/** Loads the persisted ids once. Safe to call repeatedly. */
export function loadClaimedListings(): Promise<void> {
  if (!loaded) {
    loaded = AsyncStorage.getItem(KEY)
      .then((raw) => {
        if (raw) JSON.parse(raw).forEach((id: string) => claimed.add(String(id)));
      })
      .catch(() => { /* ignore */ });
  }
  return loaded;
}

/** Marks a Buy Now vehicle as claimed so it never shows in lists again on this device. */
export async function markListingClaimed(id: string | number): Promise<void> {
  await loadClaimedListings();
  claimed.add(String(id));
  AsyncStorage.setItem(KEY, JSON.stringify([...claimed])).catch(() => { /* ignore */ });
}

export function isLocallyClaimed(id: string | number | undefined | null): boolean {
  return id != null && claimed.has(String(id));
}
