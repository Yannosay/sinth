import hljs from "highlight.js";
import { registerSinthLanguage } from "./sinth-language";

registerSinthLanguage(hljs);

export const highlight = (code: string, language: string): string => hljs.highlight(code.trimEnd(), { language }).value;
