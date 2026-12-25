import { highlight } from "./highlight";

const command = (text: string): { text: string; html: string } => ({ text, html: highlight(text, "bash") });

export default () => ({
  create: command("npx @yannosay/sinth create my-site"),
  skill: command("npx sinth skill"),
  start: ["npx @yannosay/sinth create my-site", "cd my-site", "npm install", "npm run dev"].map(command),
});
