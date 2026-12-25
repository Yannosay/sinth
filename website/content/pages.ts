import { loadPages } from "./docs";

export default async () => (await loadPages()).map(({ markdown, ...page }) => page);
