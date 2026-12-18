export const helpCommand = {
	name: "help",
	description: "Show a list of commands or help for a command.",
	usage: "/help [command]",
	details: [
		"With no argument, lists all available commands.",
		"With a command name, shows the manual for that command, e.g. /help info.",
	],
	autocomplete: {
		0: ({ commands }) => commands.map((command) => ({
			value: command.name,
			label: command.name,
		})),
	},
	run(context, args) {
		if (args.length > 1) {
			context.showMessage(`Usage: ${helpCommand.usage}`);
			return;
		}

		if (args.length === 0) {
			context.showMessage("Available commands:");
			for (const command of context.commands) {
				context.showMessage(`${command.usage} - ${command.description}`);
			}
			context.showMessage("Type /help <command> for details about a command.");
			return;
		}

		const topic = args[0].replace(/^\//, "").toLowerCase();
		const command = context.commands.find((entry) => entry.name === topic);
		if (!command) {
			context.showMessage(`Unknown command: /${topic}. Type /help to show a list of commands.`);
			return;
		}

		context.showMessage(`/${command.name}`);
		context.showMessage(`Usage: ${command.usage}`);
		context.showMessage(command.description);
		for (const detail of command.details ?? []) {
			context.showMessage(detail);
		}
	},
};
