import { helpCommand } from "./help.js";
import { infoCommand, INTRODUCTION_MESSAGES } from "./info.js";
import { infoMessagesCommand, isIntroductionMessagesEnabled } from "./info-messages.js";
import { clearCommand } from "./clear.js";
import { lookCommand } from "./look.js";
import { spinCommand } from "./spin.js";
import { whisperCommand } from "./whisper.js";
import { teleportCommand } from "./teleport.js";
import { partyCommand } from "./party.js";
import { pathCommand } from "./path.js";
import { clearPathCommand } from "./clearpath.js";
import { autoExploreCommand } from "./autoexplore.js";
import {
	muteSwitchCommand,
	muteSwitchListCommand,
	muteVariableCommand,
	muteVariableListCommand,
} from "./change-mutes.js";
import { parseCommand, CommandParseError } from "./parse.js";

export const COMMANDS = [
	helpCommand,
	infoCommand,
	infoMessagesCommand,
	clearCommand,
	clearPathCommand,
	autoExploreCommand,
	lookCommand,
	pathCommand,
	spinCommand,
	whisperCommand,
	teleportCommand,
	partyCommand,
	muteVariableCommand,
	muteSwitchCommand,
	muteVariableListCommand,
	muteSwitchListCommand,
];

export function handleChatCommand(input, { showMessage, clearMessages, getPlayer, sendMessage } = {}) {
	const show = typeof showMessage === "function" ? showMessage : () => {};

	let parsed;
	try {
		parsed = parseCommand(input);
	} catch (error) {
		if (error instanceof CommandParseError) {
			show(`Error: ${error.message} Type /help to show a list of commands.`);
			return true;
		}
		throw error;
	}

	const command = COMMANDS.find((entry) => entry.name === parsed.name);
	if (!command) {
		show(`Unknown command: /${parsed.name}. Type /help to show a list of commands.`);
		return true;
	}

	command.run({ showMessage: show, clearMessages, getPlayer, sendMessage, commands: COMMANDS }, parsed.args);
	return true;
}

export function showIntroductionMessagesIfEnabled(showMessage) {
	if (!isIntroductionMessagesEnabled()) {
		return false;
	}
	for (const line of INTRODUCTION_MESSAGES) {
		showMessage(line);
	}
	return true;
}
