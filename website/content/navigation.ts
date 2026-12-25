import { sections } from "./docs";

export default async () => (await sections()).map(s => ({ title: s.title, pages: s.pages.map(({ title, description, href }) => ({ title, description, href })) }));
