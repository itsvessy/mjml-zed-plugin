# MJML Zed Plugin

MJML language support for Zed with syntax highlighting, formatting, validation, completions, and preview.

## Features

- MJML Tree-sitter grammar (based on tree-sitter-xml)
- Formatting via Prettier (MJML parser)
- Diagnostics via MJML validation (strict/soft/off)
- Hover docs + completion detail sourced from MJML 4.18.0 docs
- Preview MJML in an external browser via code action

## Local install (dev)

1. Install dependencies:

```sh
cd server && npm install
cd ../tree-sitter-mjml && npm install
```

2. In Zed: `Extensions` → `Install Dev Extension` → select this folder.

## Settings

Zed forwards LSP settings under `lsp.mjml.settings`. You can also set a top-level `mjml` section; the server merges both.

```json
{
  "lsp": {
    "mjml": {
      "settings": {
        "validation": {
          "level": "strict",
          "enableIncludes": false
        },
        "prettier": {
          "useProjectConfig": false
        },
        "preview": {
          "outputPath": "/tmp/zed-mjml-preview.html"
        }
      }
    }
  }
}
```

- `validation.level`: `strict` | `soft` | `off`
- `validation.enableIncludes`: when `true`, MJML will resolve `mj-include` relative to the file path (opt-in for safety)
- `prettier.useProjectConfig`: when `true`, Prettier reads local config files
- `preview.outputPath`: file path written before opening in the browser

## Updating MJML docs data

The completion/hover dataset is generated from MJML package readmes and component metadata.

```sh
node server/scripts/generate-docs.js
```

## Attribution

- Tree-sitter grammar is based on tree-sitter-xml (MIT) and is hosted at https://github.com/itsvessy/tree-sitter-mjml.
- MJML docs data is sourced from MJML 4.18.0 package documentation and component definitions.
