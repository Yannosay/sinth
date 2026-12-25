import { sinth } from "./run";

export default () => sinth(new URL("../samples/old/", import.meta.url), "upgrade");
