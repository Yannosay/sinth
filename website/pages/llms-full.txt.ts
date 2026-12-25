import { loadPages } from "../content/docs";

export default async () => ["# Sinth documentation", "", ...(await loadPages()).flatMap(p => [`# ${p.title}`, "", p.markdown.trim(), ""])].join("\n");
