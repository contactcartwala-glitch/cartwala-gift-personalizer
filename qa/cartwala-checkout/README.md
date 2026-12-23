# Cartwala checkout

From qa/cartwala-checkout, run `node scripts/verify-cartwala-cod.mjs`.
Before publishing a Cartwala theme, run `node scripts/install-cartwala-cod.mjs /path/to/theme` on its local copy and inspect the diff. For known older versions of these assets, review before using --replace-cod. Repeat with --check. Unknown cart markup requires manual mapping. Keep the existing cod_review translations, public settings, native COD app proxy and Spiral cart guard. Verify both checkout buttons in both cart surfaces on the target theme. The app deployment itself does not publish theme files.
