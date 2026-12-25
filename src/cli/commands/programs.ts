import { Commands, openProject, ROOT_FLAG, VERSION } from "../command";
import { compileCommand, runCommand, testCommand } from "../program";
import { replCommand } from "../repl";
import { header } from "../ui";

export const programCommands: Commands = {
  run: {
    group: "Run Sinth on its own",
    examples: [
      ["sinth run hello.sinth Ada", "Everything after the file goes to the program, as args"],
      ["sinth run --watch report.sinth", "Run again after each change"],
    ],
    summary: "Run a Sinth program without a website",
    usage: "sinth run <file.sinth> [arguments] | sinth run --eval \"print(1 + 1)\" | sinth run -",
    flags: {
      watch: { type: "boolean", alias: "w", description: "Run again when the program or a file it imports changes" },
      eval: { type: "string", alias: "e", description: "Run this text instead of a file" },
    },
    passThrough: true,
    run: runCommand,
  },
  repl: {
    group: "Run Sinth on its own",
    summary: "Try Sinth line by line",
    usage: "sinth repl",
    flags: {},
    run: replCommand,
  },
  compile: {
    group: "Run Sinth on its own",
    examples: [
      ["sinth compile tool.sinth --out tool.mjs", "The file runs with Node.js alone"],
    ],
    summary: "Turn a program into one JavaScript file for Node.js",
    usage: "sinth compile <file.sinth> [--out file.mjs]",
    flags: { out: { type: "string", alias: "o", description: "File to write (default: next to the program, ending in .mjs)" } },
    run: compileCommand,
  },
  test: {
    group: "Keep it healthy",
    examples: [
      ["sinth test", "Run every .test.sinth file"],
      ["sinth test --watch --only price", "Rerun matching tests after each change"],
    ],
    summary: "Run the tests in files ending in .test.sinth",
    usage: "sinth test [file or folder] [--only text] [--watch] [--json] [--timeout ms]",
    flags: {
      ...ROOT_FLAG,
      only: { type: "string", description: "Run only tests whose name contains this text" },
      watch: { type: "boolean", alias: "w", description: "Run again when a test or a file it imports changes" },
      json: { type: "boolean", description: "Print the results as JSON" },
      timeout: { type: "number", description: "Milliseconds a test may take (default: 5000)" },
    },
    async run(args) {
      if (!args.flags.json) header("test", VERSION);
      const project = openProject(args, "development");
      project.config.sourcemap = true;
      return testCommand(args, project);
    },
  },
};
