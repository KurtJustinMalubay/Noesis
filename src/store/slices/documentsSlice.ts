import { deleteDocument, listDocuments } from "../../db/repositories/documentRepo";
import type { GetState, NoesisState, SetState } from "../storeTypes";

type DocumentsSlice = Pick<NoesisState, "documents" | "refreshDocuments" | "removeDocument">;

export const createDocumentsSlice = (set: SetState, get: GetState): DocumentsSlice => ({
  documents: [],

  refreshDocuments: async () => {
    const wsId = get().activeWorkspaceId ?? undefined;
    const documents = await listDocuments(wsId);
    set({ documents });
  },

  removeDocument: async (docId: string) => {
    await deleteDocument(docId);
    set({ documents: get().documents.filter((d) => d.id !== docId) });
  },
});
