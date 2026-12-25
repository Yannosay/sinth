import { highlight } from "./highlight";
import cases from "../samples/checks.json";

const lines = (code: string): string[] => highlight(code, "sinth").split("\n");
const spaced = (json: string): string => json.replace(/([:,{])(?=\S)/g, "$1 ").replace(/(?<=[^\s{])}/g, " }");

export default () => cases.map(({ source, fix, config, ...rest }) => ({
  ...rest, lines: lines(source), fixed: lines(fix)[0], rule: Object.keys(config).length ? spaced(JSON.stringify(config)) : null,
}));
