/**
 * The order that fills A4 pages best, as the old songbook did by default (songbook_manager js/song_ordering.js,
 * orderSongs): biggest songs first, each into the first page it still fits on (first-fit decreasing), and on
 * every page the songs keep the songbook's order. `heights` are the songs' heights with their gap below, `page`
 * what a page holds, `first` what the first page holds next to the contents. Returns pages of song indexes.
 */
export function packPages(heights: number[], page: number, first = page): number[][] {
	const pages: { room: number; songs: number[] }[] = [{ room: first, songs: [] }];
	for (const i of heights.map((_, i) => i).sort((a, b) => heights[b] - heights[a] || a - b)) {
		const fit = pages.find((p) => p.room >= heights[i]);
		if (fit) {
			fit.room -= heights[i];
			fit.songs.push(i);
		} else pages.push({ room: page - heights[i], songs: [i] });
	}
	return pages.map((p) => p.songs.sort((a, b) => a - b)).filter((p) => p.length);
}
