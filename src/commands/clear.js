export const clearCommand = {
	name: "clear",
	description: "Clear all messages in the chat.",
	usage: "/clear",
	details: [
		"Removes all messages currently shown in the chat.",
		"Messages are only cleared locally; other players still see them.",
	],
	run(context, args) {
		if (args.length > 0) {
			context.showMessage(`Usage: ${clearCommand.usage}`);
			return;
		}
		context.clearMessages?.();
	},
};
