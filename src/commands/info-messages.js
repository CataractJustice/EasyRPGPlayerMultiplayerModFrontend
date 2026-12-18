import { loadItem, saveItem } from "../storage.js";

const STORAGE_KEY = "easyrpg_introduction_messages";

export function isIntroductionMessagesEnabled() {
	return loadItem(STORAGE_KEY) !== "off";
}

export function setIntroductionMessagesEnabled(enabled) {
	saveItem(STORAGE_KEY, enabled ? "on" : "off");
}

export const infoMessagesCommand = {
	name: "info-messages",
	description: "Turn introduction messages on or off.",
	usage: "/info-messages <on|off>",
	details: [
		"Introduction messages are shown in the chat when the game page loads.",
		"With no argument, shows whether introduction messages are currently on or off.",
	],
	autocomplete: {
		0: ["on", "off"],
	},
	run(context, args) {
		if (args.length === 0) {
			context.showMessage(`Introduction messages are currently ${isIntroductionMessagesEnabled() ? "on" : "off"}.`);
			return;
		}

		const value = args.length === 1 ? args[0].toLowerCase() : null;
		if (value !== "on" && value !== "off") {
			context.showMessage(`Usage: ${infoMessagesCommand.usage}`);
			return;
		}

		setIntroductionMessagesEnabled(value === "on");
		context.showMessage(`Introduction messages turned ${value}.`);
	},
};
