import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import { create } from "zustand";

/** The thread whose family is open large, by thread key. The chat showing that thread draws it. */
export const useThreadFamilyViewStore = create<{ readonly openKey: string | null }>(() => ({
  openKey: null,
}));

export const openThreadFamily = (ref: ScopedThreadRef) =>
  useThreadFamilyViewStore.setState({ openKey: scopedThreadKey(ref) });

export const closeThreadFamily = () => useThreadFamilyViewStore.setState({ openKey: null });
