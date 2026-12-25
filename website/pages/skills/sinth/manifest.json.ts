import { skillFiles } from "../../../content/skill";
import version from "../../../content/version";

const site = "https://sinth.yannosay.com";

export default async () => ({
  name: "sinth",
  version: await version(),
  description: "Build, check and deploy websites written in Sinth.",
  install: `${site}/agents.md`,
  files: (await skillFiles()).map(path => ({ path, url: `${site}/skills/sinth/${path}` })),
});
