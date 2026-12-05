# Cartwala Spiral Photo Books

Cartwala-only Shopify theme module. The theme files are additive and the upload service has its own private bucket and database objects. The template names are `collection.spiral-photo-books`, `product.spiral-photo-books`, and `page.spiral-photo-books`. The page template is a review mode with a simulated cart. The studio uses the Cartwala album planning counter, upload grid and full-screen spread editor. A single editable draft and uploaded originals are stored on the device, with a Start fresh action. Preview and print fit the whole image by default. Photos crop directly on the editor and preview pages with exact print slot geometry, pointer drag, touch pinch, mouse wheel, and keyboard controls. Inline selection exposes zoom, rotation, reset, replacement, and tone controls. Changes are saved automatically and carried into both print exports. Gallery covers use four photographic studio backdrops with three book poses. The storefront follows Cartwala’s gallery, product and step-by-step editor flow. The photographed white binding is shown on the cover and open booklet. It is excluded from PDF and JPG artwork. Covers and every page of the sample album use original demonstration imagery for the selected occasion. Sample photos are separate from customer uploads.

## Catalog and printing

- One configurable book has 24 Shopify variants across three inch sizes, four inner-page packages and two orientations. Prices are identical across orientations.
- An inner page means one printed side. A 10-page package has 5 duplex sheets and 2 additional covers. PDF export starts with the front cover, includes inner pages in reading order, and ends with the back cover.
- Files use RGB at 300 pixels per inch and the selected trim size. Print the inner pages duplex separately from the two covers. The PDF includes a duplex preference for a left-bound book. Page art allows room for the spiral along the inner edge.
- The 80 design presets use original canvas artwork, ten layout treatments and eight occasions. Archived Album Printing references that rely on third-party design assets are excluded.

## Fulfilment and uploads

- Shopify Ajax Cart receives the Shopify variant ID and a private line-item property named `_SpiralBook`. The order property contains a UUID. Cartwala staff can use it to find the book folder in the existing Cartwala project's private `cartwala-spiral-private` bucket in the Supabase dashboard.
- The folder contains `print.pdf`, individually numbered JPGs, originals in their source format, and `book.json` with original filenames and page details. Shopify receives no public photo URLs. The storefront can download the original files and print assets directly from the preview while the editor is open.
- New upload sessions are rate limited, and files require a scoped, short-lived token. Unfinished uploads older than 24 hours are cleaned up on new upload activity. Sealed folders are retained for fulfilment. Limit purchase-mode activation to a separately approved release.
- Maximum original size is 20 MiB per photo and 180 MiB in aggregate. The editor supports 1, 2, 4 or 6 photos per inner page plus one photo per cover. The fixed spiral punching gutter is 0.30 inches. The print files use the selected trim dimensions in either orientation. Supported input formats are JPEG, PNG, WebP and HEIC/HEIF with HEVC encoding. HEIC is decoded in the browser. Where native decoding is unavailable, the editor loads the versioned, integrity-checked heic-to decoder. The original HEIC bytes are preserved. For a new database, run `storage/install.sql` followed by `storage/allow-heic.sql`.

## Verification

`python tests/browser.py` runs Playwright, Pillow and pypdf against the same editor markup and assets on desktop and mobile. Set `SPIRAL_CHROMIUM` to use a local Chromium binary. The last test uses a cart fixture and checks artwork upload, order properties and ambiguous-response recovery.

`SPIRAL_STORAGE_URL=<test-endpoint> python tests/storage.py` checks private file upload, manifest verification, repeat requests, and access denial. It creates one sealed folder of synthetic test images.
