import type { BotEmbed, BotEmbedField } from "../core/types.ts";

/**
 * The subset of methods shared by the Discord and Fluxer embed builders.
 * Both SDKs implement these with the same camelCase option objects, so the
 * mapping from a {@link BotEmbed} lives here once.
 */
export interface EmbedSink {
	setTitle(title: string): unknown;
	setDescription(description: string): unknown;
	setURL(url: string): unknown;
	setColor(color: number): unknown;
	setTimestamp(timestamp: Date): unknown;
	setFooter(options: { text: string; iconURL?: string }): unknown;
	setAuthor(options: { name: string; iconURL?: string; url?: string }): unknown;
	setImage(url: string): unknown;
	setThumbnail(url: string): unknown;
}

/** Writes embed fields; Discord and Fluxer take them in different shapes. */
export type FieldWriter = (fields: BotEmbedField[]) => unknown;

/** Copies a platform-agnostic embed into a platform embed builder. */
export function applyEmbed(sink: EmbedSink, embed: BotEmbed, writeFields: FieldWriter): void {
	if (embed.title) sink.setTitle(embed.title);
	if (embed.description) sink.setDescription(embed.description);
	if (embed.url) sink.setURL(embed.url);
	if (typeof embed.color === "number") sink.setColor(embed.color);
	if (embed.timestamp) sink.setTimestamp(new Date(embed.timestamp));
	if (embed.footer) {
		sink.setFooter({
			text: embed.footer.text,
			...(embed.footer.iconUrl ? { iconURL: embed.footer.iconUrl } : {}),
		});
	}
	if (embed.author) {
		sink.setAuthor({
			name: embed.author.name,
			...(embed.author.iconUrl ? { iconURL: embed.author.iconUrl } : {}),
			...(embed.author.url ? { url: embed.author.url } : {}),
		});
	}
	if (embed.image) sink.setImage(embed.image.url);
	if (embed.thumbnail) sink.setThumbnail(embed.thumbnail.url);
	if (embed.fields && embed.fields.length > 0) writeFields(embed.fields);
}
