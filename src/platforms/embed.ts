import type { BotEmbed, BotEmbedField } from "../core/types.ts";

/**
 * The subset of methods shared by the Discord and Fluxer embed builders.
 * Both SDKs implement these with the same camelCase option objects, so the
 * mapping from a {@link BotEmbed} lives here once.
 */
export interface EmbedSink {
	setTitle(title: string): unknown;
	setDescription(description: string): unknown;
	setColor(color: number): unknown;
	setFooter(options: { text: string; iconURL?: string }): unknown;
	setImage(url: string): unknown;
}

/** Writes embed fields; Discord and Fluxer take them in different shapes. */
export type FieldWriter = (fields: BotEmbedField[]) => unknown;

/** Copies a platform-agnostic embed into a platform embed builder. */
export function applyEmbed(sink: EmbedSink, embed: BotEmbed, writeFields: FieldWriter): void {
	if (embed.title) sink.setTitle(embed.title);
	if (embed.description) sink.setDescription(embed.description);
	if (typeof embed.color === "number") sink.setColor(embed.color);
	if (embed.footer) {
		sink.setFooter({
			text: embed.footer.text,
			...(embed.footer.iconUrl ? { iconURL: embed.footer.iconUrl } : {}),
		});
	}
	if (embed.image) sink.setImage(embed.image.url);
	if (embed.fields && embed.fields.length > 0) writeFields(embed.fields);
}
