import { highlight } from "./highlight";

const text = 'Heading {\n  "404 - Page not found"\n}';

export default () => ({ text, html: highlight(text, "sinth") });
