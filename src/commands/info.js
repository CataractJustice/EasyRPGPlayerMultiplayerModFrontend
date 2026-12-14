export const INTRODUCTION_MESSAGES = [
	"Type `/help` to show a list of commands.",
	"Type `/info-messages <on|off>` to toggle introduction messages.",
	"Type `/info` to show informational messages.",
	"Press `Tab` to focus the chat and start typing, and press `Tab` again to go back to the game.",
	"You can add `?integrated-chat` to the URL to enable in-game chat.",
	"You can add `?test-play` to the URL to enable debug features.",
	"Press and hold `F` for 3x speed or `G` for 10x speed.",
	"You can change your character sprite in the menu (using the gear icon in the bottom-right corner, or by selecting Menu on mobile).",
	"You can share an in-game screenshot by pressing the screenshot button, opening `Saved Screenshots` in the menu, and clicking the \"Add to Chat\" button. A PNG screenshot will be saved to your computer, while a game-state screenshot will be saved on the server and made available in chat.",
	"You can change multiplayer-related settings by opening the game menu and selecting the `Multiplayer` option.",
	"You can save your guest account and load it on another device by opening `Account Info` in the account menu, copying your Guest UUID, and then selecting `Load Guest Account` in the account menu on the other device.",
	"You can register an account to preserve all your guest account information.",
	"You can use `!` prefix to send messages in global chat, or click a [L]/[G] toggle to switch between sending messages in local and global chat."
];

export const infoCommand = {
	name: "info",
	description: "Show informational messages.",
	usage: "/info",
	details: [
		"Shows the introduction messages, including when introduction messages are turned off.",
	],
	run(context, args) {
		if (args.length > 0) {
			context.showMessage(`Usage: ${infoCommand.usage}`);
			return;
		}
		for (const line of INTRODUCTION_MESSAGES) {
			context.showMessage(line);
		}
	},
};
