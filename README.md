# Photo Album Editor

Make a printed photo book in your browser. Choose a folder with photos, arrange them on pages, write captions, and save a PDF for the print shop.

**Your photos stay on your computer.** There is no server behind the page and nothing is uploaded. The page also carries a security policy that tells the browser to refuse any connection to the internet.

## Use it

Open `index.html` in a browser on a computer (Windows, Mac or Linux). You can download that one file and open it without a web server.

- **Chrome and Edge** work best: they can remember the photo folder.
- **Firefox and Safari** (16.4 or newer) ask for the folder again when you export after a reload.
- JPG, PNG, WebP and iPhone photos (HEIC) are supported.
- On a Mac, photos in the Photos app have to be exported to a folder first.

Your book is stored in the browser. Browsers may clear that, so now and then use **Book → Save as file**. The file holds pages, texts and settings, but not the photos.

## Pages

Landscape pages of 297 × 210 mm (842 × 595 points) with 1 to 4 photos each. Pictures are saved at up to 300 dpi in sRGB. The export asks for a size goal in MB (300 MB at first, `maxPdf` in `src/layout.js`; the last goal is remembered) or full quality. It can also split the book into several PDFs that each stay under the goal, at full quality, cut only between double pages. To reach the goal without splitting it lowers the JPEG quality of the photos, and below quality 70 their pixels, then tells you how much smaller the PDF got and how much quality that cost.

The top left of each double page shows the month of its photos, in the language of the browser. It can be changed on the page or turned off in Settings.

## Change it

`index.html` is built from `src/` and `lib/`. It needs only Python, no packages:

    python build.py

| File | What it does |
|---|---|
| `src/page.html` | the editor |
| `src/layout.js` | page size, layouts, default settings |
| `src/engine.js` | photo folder, storage in the browser |
| `src/worker.js` | reads photos and cuts them for the PDF |
| `src/pdf.js` | writes the PDF |
| `src/icon.svg`, `src/icon-48.png`, `src/icon-180.png` | the paw icon for tabs and home screens |
| `preview.jpg` | the picture shown with shared links |
| `legal.html` | Impressum and privacy text of the public page. Replace it and the links to it if you publish your own copy |

## Included software

- [libheif-js](https://github.com/catdad-experiments/libheif-js) 1.23.7 (libheif and libde265), LGPL 3.0, see `lib/libheif-LICENSE.txt`
- [Roboto Light and Bold](https://github.com/googlefonts/roboto), Apache 2.0, see `lib/Roboto-LICENSE.txt`

## License

The editor's own code is under the [MIT License](LICENSE). The included software above keeps its own licenses.
