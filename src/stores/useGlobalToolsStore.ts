import { create } from "zustand";

interface GlobalToolsState {
  releaseMasterOpen: boolean;
  releaseMasterRepoPaths: string[] | null;
  workReportOpen: boolean;
  workReportRepoPaths: string[] | null;
  openReleaseMaster: (repoPaths?: string[] | null) => void;
  closeReleaseMaster: () => void;
  openWorkReport: (repoPaths?: string[] | null) => void;
  closeWorkReport: () => void;
}

export const useGlobalToolsStore = create<GlobalToolsState>((set) => ({
  releaseMasterOpen: false,
  releaseMasterRepoPaths: null,
  workReportOpen: false,
  workReportRepoPaths: null,
  openReleaseMaster: (repoPaths = null) =>
    set({ releaseMasterOpen: true, releaseMasterRepoPaths: repoPaths ?? null }),
  closeReleaseMaster: () =>
    set({ releaseMasterOpen: false, releaseMasterRepoPaths: null }),
  openWorkReport: (repoPaths = null) =>
    set({ workReportOpen: true, workReportRepoPaths: repoPaths ?? null }),
  closeWorkReport: () =>
    set({ workReportOpen: false, workReportRepoPaths: null }),
}));
