Monochrome provider marks from `@lobehub/icons-static-svg` 1.101.0 (MIT,
https://github.com/lobehub/lobe-icons). The fixed `1em` size and inline
style were stripped so `ProviderLogo` sizes them. The marks belong to
their owners.

The set is hand-picked: model labs and inference hosts a Provider is likely
to be, plus the local runtimes (Ollama, vLLM, LM Studio). A file's name is
its logo key, the value a Provider's `logo` holds; `~/lib/providerLogos.ts`
picks up every file here, so adding a mark means dropping in its file. The
picker shows the file's `<title>`, unless that module names it otherwise.

Marks lobe-icons lacks come from the Provider's own site, cut down to the
same shape (one `currentColor` fill, no styles or comments):

- `tokenharbor.svg` is tokenharbor.ai's `/logo.svg` with a viewBox cropped
  to the mark.
- `tokenrouter-io.svg` is www.tokenrouter.io's `/favicon.svg`.
- `tokenrouter.svg` is redrawn from www.tokenrouter.com's only mark, a PNG
  (`/logo-without-title.png`), at its measured proportions.
- `bitdeer.svg` is the mark alone from the horizontal logo in
  www.bitdeer.ai's bundle (`/_next/static/media/logo.*.svg`), with a
  viewBox cropped to it.
- `experiential.svg` is www.experientiallabs.ai's `/icon.svg` without its
  background square.
- `cent.svg` is cent-ai.dev's `/logo-mark.svg`, redrawn as one `currentColor`
  mark with the coin outline, C and cent bar kept.
- `orcarouter.svg` is traced from the blue of www.orcarouter.ai's only
  mark, a PNG (`/orca-logo-classic.png`).
- `opendesign.svg` is traced from open-design.ai's 180px app icon
  (`/files/f6843349…`, served as the apple-touch-icon).
- `vibe-ways.svg` is vibeways.dev's `/favicon.svg` with the dark tile dropped
  and the viewBox cropped to the mark, which is wide rather than square.
- `workbuddy.svg` is the mark inside www.workbuddy.ai's app icon (`logo.svg`
  on its CDN), with the teal badge and its gradients dropped and the viewBox
  cropped to the mark.
- `river.svg` is the inline mark in river.ai's header, kept as its four
  `currentColor` paths with the viewBox squared off around them.
- `hinoki.svg` is hinoki.security's `/assets/beta/logomark.svg`, kept as its
  one `currentColor` path.
- `byteplus.svg` is the mark in byteplus.com's footer logo
  (`byteplus_logo_footer.svg`), with its white fill turned into
  `currentColor`.
- `freepi.svg` is freepi.ai's `/icon.svg` with the white tile, the white
  arrow and the dark pill dropped, its two-colour strokes kept in one
  `currentColor`, and the viewBox squared around the mark.
- `coralbricks.svg` is www.coralbricks.ai's `/favicon.svg` with its one
  fill turned into `currentColor`.
- `refuseless.svg` is docs.refuseless.com's `/favicon.svg` with its stroke
  turned into `currentColor`.
