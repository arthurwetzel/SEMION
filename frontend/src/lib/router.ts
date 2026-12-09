import { useEffect, useState } from "react";

export type Route =
  | { view: "ask"; q?: string }
  | { view: "concepts"; id?: string }
  | { view: "inbox"; id?: string }
  | { view: "check" }
  | { view: "import" };

export function parse(hash: string): Route {
  const [path, query] = hash.replace(/^#\/?/, "").split("?");
  const [view, id] = path.split("/").map(decodeURIComponent);
  const params = new URLSearchParams(query ?? "");
  switch (view) {
    case "konzepte":
      return { view: "concepts", id: id || undefined };
    case "inbox":
      return { view: "inbox", id: id || undefined };
    case "pruefen":
      return { view: "check" };
    case "import":
      return { view: "import" };
    default:
      return { view: "ask", q: params.get("q") ?? undefined };
  }
}

export function href(r: Route): string {
  switch (r.view) {
    case "concepts":
      return "#/konzepte" + (r.id ? "/" + encodeURIComponent(r.id) : "");
    case "inbox":
      return "#/inbox" + (r.id ? "/" + encodeURIComponent(r.id) : "");
    case "check":
      return "#/pruefen";
    case "import":
      return "#/import";
    default:
      return "#/fragen" + (r.q ? "?q=" + encodeURIComponent(r.q) : "");
  }
}

export const go = (r: Route) => {
  window.location.hash = href(r);
};

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parse(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parse(window.location.hash));
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return route;
}
