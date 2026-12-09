import type { CommandDeps } from "../deps.ts";
import { COLORS, FOOTER_TEXT } from "../theme.ts";
import type { CommandDefinition } from "../types.ts";

/** Minimum time between GIF searches for one user. */
const THROTTLE_MS = 3_000;

export function createGifCommand(deps: CommandDeps): CommandDefinition {
	// In-memory per-user throttle; it only needs to survive the process.
	const lastUse = new Map<string, number>();

	return {
		name: "gif",
		description: "Fetch a bear GIF.",
		group: "fun",
		slow: true,
		options: [
			{
				name: "query",
				description: "What should the bear look for? (default: bear)",
				type: "string",
				required: false,
				default: "bear",
				rest: true,
			},
		],
		async run(ctx) {
			const now = Date.now();
			for (const [userId, at] of lastUse) {
				if (now - at >= THROTTLE_MS) lastUse.delete(userId);
			}
			if (now - (lastUse.get(ctx.user.id) ?? 0) < THROTTLE_MS) {
				return {
					content: "Slow down a little; the bear needs to breathe.",
					ephemeral: true,
				};
			}
			lastUse.set(ctx.user.id, now);

			const raw = ctx.options.query;
			const query = typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : "bear";
			const result = await deps.gif.search(query);

			if (!result) {
				return {
					embeds: [
						{
							title: "🐻 No luck",
							description: `The den found no GIF for **${query}**. Try another search term.`,
							color: COLORS.error,
							footer: { text: FOOTER_TEXT },
						},
					],
				};
			}

			const embed = {
				title: `🐻 ${result.title ?? `${query} GIF`}`.slice(0, 256),
				description: `Requested by <@${ctx.user.id}>`,
				color: COLORS.primary,
				image: { url: result.url },
				footer: { text: `${FOOTER_TEXT} • ${result.provider}` },
			};

			return {
				embeds: [embed],
			};
		},
	};
}
