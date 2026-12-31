export function getRoundDuration(
	round,
	{ start = 15, min = 3, step = 2 } = {},
) {
	const pairIndex = Math.ceil(round / 2) - 1;
	return Math.max(start - pairIndex * step, min);
}
