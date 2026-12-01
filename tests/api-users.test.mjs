import assert from "node:assert/strict";
import test from "node:test";
import {
	fetchUsernameById,
	invalidateUsernameById
} from "../src/api-users.js";

test("deduplicates pending username lookups and caches named profiles", async (t) => {
	const originalFetch = globalThis.fetch;
	const requests = [];
	globalThis.fetch = async (url) => {
		requests.push(url);
		return {
			ok: true,
			json: async () => ({ id: "9007199254740993", username: "Player" })
		};
	};
	t.after(() => {
		globalThis.fetch = originalFetch;
		invalidateUsernameById("9007199254740993");
	});

	const results = await Promise.all([
		fetchUsernameById("9007199254740993"),
		fetchUsernameById("9007199254740993")
	]);
	assert.equal(requests.length, 1);
	assert.equal(requests[0], "http://localhost:4040/api/users/9007199254740993");
	assert.deepEqual(results[0], results[1]);
	assert.deepEqual(await fetchUsernameById("9007199254740993"), results[0]);
	assert.equal(requests.length, 1);

	invalidateUsernameById("9007199254740993");
	await fetchUsernameById("9007199254740993");
	assert.equal(requests.length, 2);
});

test("does not cache guest profiles without a username", async (t) => {
	const originalFetch = globalThis.fetch;
	let requests = 0;
	globalThis.fetch = async () => ({
		ok: true,
		json: async () => ({
			id: "42",
			username: ++requests === 1 ? null : "GuestName"
		})
	});
	t.after(() => {
		globalThis.fetch = originalFetch;
		invalidateUsernameById("42");
	});

	assert.equal((await fetchUsernameById("42")).username, null);
	assert.equal((await fetchUsernameById("42")).username, "GuestName");
	assert.equal(requests, 2);
});
