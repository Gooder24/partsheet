/** A tap anywhere in a table's row opens the row's link; browsers do not agree on stretching a link over a row. */
export function wholeRow(table: HTMLElement) {
	const onclick = (e: MouseEvent) => {
		const t = e.target as HTMLElement;
		if (!t.closest('a, button') && !getSelection()?.toString()) t.closest('tr')?.querySelector('a')?.click();
	};
	table.addEventListener('click', onclick);
	return { destroy: () => table.removeEventListener('click', onclick) };
}
