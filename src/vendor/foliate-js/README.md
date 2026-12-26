# foliate-js (vendored)

Copies of `epub.js` and `epubcfi.js` from <https://github.com/johnfactotum/foliate-js>,
commit `78914aef4466eb960965702401634c2cb348e9b1`, MIT licence (see `LICENSE`).

The upstream API is not stable, so the files are pinned here. `epub.d.ts` is ours.
When a file has to be changed, list the change below.

## Local changes

- `epub.js`: `isUUID` ignores case. With an upper-case UUID the key of Adobe-obfuscated fonts was all zeros and the fonts stayed scrambled.
