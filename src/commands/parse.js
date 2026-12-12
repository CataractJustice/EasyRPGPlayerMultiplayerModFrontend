export class CommandParseError extends Error {
	constructor(message) {
		super(message);
		this.name = "CommandParseError";
	}
}

export function tokenizeCommandLine(input) {
	const tokens = [];
	let current = "";
	let inToken = false;
	let quote = null;

	for (let i = 0; i < input.length; i++) {
		const ch = input[i];

		if (quote === "'") {
			if (ch === "'") {
				quote = null;
			} else {
				current += ch;
			}
			continue;
		}

		if (quote === '"') {
			if (ch === '"') {
				quote = null;
			} else if (ch === "\\") {
				if (i + 1 >= input.length) {
					throw new CommandParseError("Unterminated quote.");
				}
				current += input[++i];
			} else {
				current += ch;
			}
			continue;
		}

		if (ch === " " || ch === "\t") {
			if (inToken) {
				tokens.push(current);
				current = "";
				inToken = false;
			}
		} else if (ch === "'" || ch === '"') {
			quote = ch;
			inToken = true;
		} else if (ch === "\\") {
			if (i + 1 >= input.length) {
				throw new CommandParseError("Trailing escape character.");
			}
			current += input[++i];
			inToken = true;
		} else {
			current += ch;
			inToken = true;
		}
	}

	if (quote !== null) {
		throw new CommandParseError("Unterminated quote.");
	}
	if (inToken) {
		tokens.push(current);
	}
	return tokens;
}

export function parseCommand(input) {
	const [first = "", ...args] = tokenizeCommandLine(input);
	const rawName = first.startsWith("/") ? first.slice(1) : first;
	return { name: rawName.toLowerCase(), args };
}
