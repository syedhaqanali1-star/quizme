export type RoutePage = "Login" | "Home" | "Set Details" | "My Sets" | "Create" | "Create AI" | "Create Manual" | "Discover" | "Study" | "Live Games" | "Recent" | "Favorites" | "Settings" | "Assistant" | "Learn";

const routes: Record<RoutePage, string> = {
  Login: "/login",
  Home: "/home",
  "Set Details": "/set",
  "My Sets": "/sets",
  Create: "/sets/new",
  "Create AI": "/sets/new/ai",
  "Create Manual": "/sets/new/manual",
  Discover: "/discover",
  Study: "/study",
  "Live Games": "/live",
  Recent: "/recent",
  Favorites: "/favorites",
  Settings: "/settings",
  Assistant: "/assistant",
  Learn: "/learn",
};

export function pagePath(page: RoutePage, studySetId?: string) {
  if (page === "Study" && studySetId) return `/study/${encodeURIComponent(studySetId)}`;
  if (page === "Set Details" && studySetId) return `/set/${encodeURIComponent(studySetId)}`;
  return routes[page];
}

export function selectedStudyIdFromPath(pathname: string) {
  const match = pathname.match(/^\/(?:study|set)\/([^/]+)$/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

export function pageFromPath(pathname: string): RoutePage {
  if (pathname === "/signup") return "Login";
  if (pathname === "/history") return "Recent";
  if (pathname === "/join" || pathname === "/host" || pathname === "/live") return "Live Games";
  if (pathname.startsWith("/sets/new/ai")) return "Create AI";
  if (pathname.startsWith("/sets/new/manual") || /^\/sets\/[^/]+\/edit$/.test(pathname)) return "Create Manual";
  if (pathname === "/") return "Home";
  if (pathname.startsWith("/set/")) return "Set Details";
  if (pathname.startsWith("/study")) return "Study";
  if (pathname === "/learn" || pathname.startsWith("/learn/")) return "Learn";
  return (Object.entries(routes).find(([, path]) => path === pathname)?.[0] as RoutePage) || "Home";
}

export type LearnTab = "chat" | "code" | "solve";
export function learnPath(spaceId?: string | null, tab: LearnTab = "chat") {
  return spaceId ? `/learn/${encodeURIComponent(spaceId)}/${tab}` : routes.Learn;
}
export function learnRouteFromPath(pathname: string): { id: string | null; tab: LearnTab } {
  const match = pathname.match(/^\/learn\/([^/]+)(?:\/(chat|code|solve))?\/?$/);
  if (!match) return { id: null, tab: "chat" };
  let id = match[1];
  try { id = decodeURIComponent(id); } catch { /* keep raw */ }
  return { id, tab: (match[2] as LearnTab) || "chat" };
}
