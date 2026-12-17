const KEY = "markdf.session.v1";

export interface SessionData {
  paths: string[];
  active: string | null;
  sidebarRoot: string | null;
  sidebarOpen: boolean;
}

export function parseSession(raw: string | null): SessionData {
  const empty: SessionData = { paths: [], active: null, sidebarRoot: null, sidebarOpen: false };
  if (!raw) return empty;
  try {
    const v = JSON.parse(raw) as Partial<SessionData>;
    return {
      paths: Array.isArray(v.paths) ? v.paths.filter((p): p is string => typeof p === "string") : [],
      active: typeof v.active === "string" ? v.active : null,
      sidebarRoot: typeof v.sidebarRoot === "string" ? v.sidebarRoot : null,
      sidebarOpen: v.sidebarOpen === true,
    };
  } catch {
    return empty;
  }
}

export class SessionService {
  load(): SessionData {
    return parseSession(localStorage.getItem(KEY));
  }

  save(data: SessionData): void {
    localStorage.setItem(KEY, JSON.stringify(data));
  }
}
