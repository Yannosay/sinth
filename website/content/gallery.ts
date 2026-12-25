import { readFile } from "node:fs/promises";
import { highlight } from "./highlight";

const GROUPS: [file: string, title: string, items: Record<string, string>][] = [
  ["Actions", "Actions", {
    Button: "Starts something. With href it is a link that looks the same.",
    Dropdown: "A button with more actions, for mouse, touch and arrow keys.",
    Popover: "A small area next to its button, for filters and short forms.",
    CommandMenu: "Finds pages and actions by typing. The search of this website is one.",
    Tooltip: "Explains a control on hover and focus.",
    Kbd: "Shows a key.",
  }],
  ["Forms", "Forms", {
    Field: "Text, email, password, number or several lines, with hint and error.",
    Select: "One of a few options, as a native control.",
    Combobox: "One of many options, found by typing. Accents and case do not matter.",
    DatePicker: "A calendar that works with the keyboard and in every language.",
    NumberField: "A number with buttons, limits and steps.",
    Slider: "A number where the exact value matters less.",
    Segmented: "One of a few options, all visible.",
    TagInput: "A list of short texts. Pasted lists are split.",
    FileUpload: "Click or drop, checked for type and size.",
    Checkbox: "Yes or no, as part of a form.",
    RadioGroup: "One of a few options that need an explanation.",
    Toggle: "Switches a setting at once.",
  }],
  ["Feedback", "Feedback and dialogs", {
    Alert: "A message that stays on the page.",
    Badge: "A short state next to something.",
    Toaster: "The place where toast() shows its notifications.",
    Modal: "A dialog in the center or a panel at the side.",
    Dialogs: "The place where ask() asks its questions.",
    ProgressBar: "How far something is, or that it is running.",
    Spinner: "Something is loading.",
    Skeleton: "The shape of what will appear.",
    EmptyState: "What to do when there is nothing yet.",
  }],
  ["Data", "Data", {
    Table: "Columns with formats, alignment and sorting.",
    Pagination: "The pages of a long list.",
    VirtualList: "Draws only the visible rows. This one has 100,000.",
    Stat: "One number, and how it changed.",
    Steps: "Where someone is in a process.",
    Timeline: "What happened, in order.",
    Avatar: "A picture, or the initials without one.",
  }],
  ["Layout", "Layout and navigation", {
    Card: "Content that belongs together.",
    Tabs: "Several views in one place.",
    Accordion: "An answer that opens on demand.",
    Navbar: "The bar at the top of a website.",
    Breadcrumbs: "The way back up.",
    Panel: "Controls that float over other content.",
    Divider: "A line, with a word if needed.",
    Inline: "Side by side.",
    VStack: "One below the other.",
    Columns: "As many columns as fit.",
    Content: "The width of a page.",
  }],
];

const folder = new URL("../components/gallery/", import.meta.url);

function example(source: string, name: string): string {
  const body = new RegExp(`^component ${name}Example\\(\\) \\{\\n([\\s\\S]*?)\\n\\}$`, "m").exec(source)?.[1];
  if (!body) throw new Error(`components/gallery has no ${name}Example`);
  const code = body.replace(/^ {2}/gm, "");
  const library = (/^import \{ ([^}]+) \} from "sinth:ui"/m.exec(source)?.[1] ?? "").split(", ").filter(word => new RegExp(`\\b${word}\\(|\\b${word} \\{`).test(code));
  return `import { ${library.join(", ")} } from "sinth:ui"\n\n${code}`;
}

export default () => Promise.all(GROUPS.map(async ([file, title, items]) => {
  const source = (await readFile(new URL(`${file}.sinth`, folder), "utf-8")).replace(/\r\n/g, "\n");
  return { title, items: Object.entries(items).map(([name, text]) => ({ name, text, id: name.toLowerCase(), html: highlight(example(source, name), "sinth") })) };
}));
