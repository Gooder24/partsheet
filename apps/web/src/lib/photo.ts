// Photos of a songbook for the import (Fotka). The reader on asus sees 2576 px at most, so a phone's photo is made
// that small before it goes out: less to send over mobile data, and an iPhone's HEIC becomes a JPEG on the way.

export const MAX_PHOTOS = 20;
const LONG_SIDE = 2576;

export async function shrinkPhoto(file: File): Promise<File> {
	try {
		const img = await createImageBitmap(file, { imageOrientation: 'from-image' });
		const k = Math.min(1, LONG_SIDE / Math.max(img.width, img.height));
		const canvas = document.createElement('canvas');
		canvas.width = Math.round(img.width * k);
		canvas.height = Math.round(img.height * k);
		canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
		img.close();
		const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.88));
		return blob ? new File([blob], file.name.replace(/\.[^.]+$/, '') + '.jpg', { type: 'image/jpeg' }) : file;
	} catch {
		return file; // a format this browser cannot open goes as it is, and the import says so
	}
}
