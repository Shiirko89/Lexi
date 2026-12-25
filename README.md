# Lexi

A personal vocabulary, grammar and speaking trainer for iPhone and iPad (installable web app).

- Add single words or a whole list; meaning, example, Slovak translation and grammar pattern are looked up.
- Spaced repetition with varied exercises, 19 grammar lessons (A2 to C1), mixed grammar practice and speaking drills.
- Works offline. Optional sync between devices through a secret GitHub gist (Settings → Sync across devices).

Install: open the GitHub Pages URL in Safari → Share → Add to Home Screen.

Development: source is in `dev/src`. Run `python3 dev/build.py` and copy `dev/dist/*` to the repository root.
Tests in `dev/tests` need Playwright and expect a built `dist` folder in the working directory.
